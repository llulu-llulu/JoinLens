"""用 SQLite 的实际连接结果校验 JoinLens。运行 python3 tests/verify_sql.py。"""

import json
import random
import sqlite3
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SEED = 60517
RUNNER = """
const {audit} = require('./lib/engine.js');
const cases = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const results = cases.map(({name, left, right, options}) => {
  try {
    return audit(left, right, options).summary;
  } catch (e) {
    throw new Error(name + ' trim=' + options.trim, {cause: e});
  }
});
process.stdout.write(JSON.stringify(results));
"""


def samples():
    a, b, c = ("000001", "2021"), ("000001", "2022"), ("000002", "2021")
    yield "一一对应", [a, b, c], [c, b, a]
    yield "无交集", [a, a], [b, c]
    yield "漏配和扩行相抵", [a, b, c], [a, a, c]
    yield "多对多与单侧重复", [a, a, b, b, c], [a, a, a, b, c, c]
    yield "双侧多组多对多", [a, b, b, a, a], [a, a, b, b, c]
    blanks = [("", "2021"), (" ", "2022"), ("x", "\t"), (None, "y"), ("x", None)]
    yield "空键永不匹配", blanks, blanks + [("", "2021")]
    yield "保留前导零和大小写", [a, ("ABC", "X")], [("1", "2021"), ("abc", "X")]
    yield "复合键边界", [("a|b", "c"), ("a", "b,c")], [("a", "b|c"), ("a,b", "c")]
    yield "首尾与内部空格", [(" 海 天　", "2021"), ("海天", "2021")], [("海 天", " 2021")]
    yield "去空白后产生多对多", [a, ("000001 ", "2021")], [a, ("　000001", "2021\n")]

    rng = random.Random(SEED)
    tokens = ["1", "01", " 1", "孵化器", "孵化器　", "A", "a", "a,b", 'a"b', "a|b",
              "a\nb", "2022", " 2022 ", "2023", "", None, "\t", "　"]

    def key():
        return rng.choice(tokens), rng.choice(tokens)

    for n in range(150):
        pool = [key() for _ in range(rng.randint(1, 12))]

        def draw():
            return [rng.choice(pool) if rng.random() < 0.75 else key()
                    for _ in range(rng.randint(1, 40))]

        yield f"随机样本 {n + 1}", draw(), draw()


def table(keys, rows):
    return {"headers": keys, "rows": rows, "lines": list(range(2, len(rows) + 2))}


def sql_reference(db, left, right, trim):
    # 仅将缺失分量转换为 SQL NULL，让 SQL 的等值连接自然排除它们。
    def component(s):
        if s is None or not s.strip():
            return None
        return s.strip() if trim else s

    for side, rows in (("l", left), ("r", right)):
        db.execute(f"DELETE FROM {side}")
        db.executemany(f"INSERT INTO {side} VALUES (?, ?)",
                       ((component(x), component(y)) for x, y in rows))

    result = db.execute("""
        WITH pairs AS (
            SELECT l.rowid AS lid, r.rowid AS rid, l.x, l.y
            FROM l INNER JOIN r USING (x, y)
        ), counts AS (
            SELECT (SELECT count(*) FROM l) AS leftRows,
                   (SELECT count(*) FROM r) AS rightRows,
                   count(DISTINCT lid) AS matchedLeft,
                   count(DISTINCT rid) AS matchedRight,
                   (SELECT count(*) FROM l WHERE x IS NULL OR y IS NULL) AS invalidLeft,
                   (SELECT count(*) FROM r WHERE x IS NULL OR y IS NULL) AS invalidRight,
                   count(*) AS innerRows,
                   (SELECT count(*) FROM l LEFT JOIN r USING (x, y)) AS leftJoinRows,
                   (SELECT count(*) FROM (
                       SELECT x, y FROM pairs GROUP BY x, y
                       HAVING count(DISTINCT lid) > 1 AND count(DISTINCT rid) > 1
                   )) AS manyManyKeys
            FROM pairs
        )
        SELECT *, leftJoinRows - leftRows AS extraRows,
               leftRows - matchedLeft AS missingLeft,
               rightRows - matchedRight AS missingRight
        FROM counts
    """).fetchone()
    return dict(result)


def main():
    cases = []
    for name, left, right in samples():
        for trim in (False, True):
            options = {"leftKeys": ["id", "year"], "rightKeys": ["code", "time"],
                       "expect": "1:1", "trim": trim}
            cases.append({"name": name, "options": options,
                          "left": table(options["leftKeys"], left),
                          "right": table(options["rightKeys"], right)})

    raw = subprocess.check_output(
        ["node", "-e", RUNNER], cwd=ROOT, input=json.dumps(cases).encode()
    )
    summaries = json.loads(raw)
    if len(summaries) != len(cases):
        raise AssertionError("引擎返回的样本数不符")

    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript("CREATE TABLE l(x TEXT, y TEXT); CREATE TABLE r(x TEXT, y TEXT);")
    for case, actual in zip(cases, summaries):
        expected = sql_reference(db, case["left"]["rows"], case["right"]["rows"],
                                 case["options"]["trim"])
        diff = {k: (v, actual.get(k)) for k, v in expected.items() if actual.get(k) != v}
        if diff:
            raise AssertionError(f"{case!r}\n不同项（SQLite, JoinLens）{diff}")
    db.close()
    print(f"SQLite 对照通过，{len(cases)} 组 × {len(expected)} 项指标，随机种子 {SEED}。")


if __name__ == "__main__":
    main()
