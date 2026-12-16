"""Optional Chromium end-to-end checks. Build the offline file first."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
import csv
import os
import shutil
from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT/'JoinLens.html').read_text(encoding='utf-8')
with sync_playwright() as pw, TemporaryDirectory() as tmp:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
    p = browser.new_page(viewport={"width": 1320, "height": 940},accept_downloads=True)
    p.set_default_timeout(5000)
    errors,requests = [],[]
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('request', lambda r: requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
    p.set_content(HTML)
    def number(n):
        assert p.inner_text('#headline strong') == f'{n:,}行', p.inner_text('#headline')
    def download(sel):
        with p.expect_download() as d:
            p.click(sel)
        return d.value.path().read_text(encoding='utf-8-sig')
    def load(left,right):
        p.click('#import')
        p.set_input_files('#file0',left)
        p.set_input_files('#file1',right)
        p.wait_for_selector('#analyze:enabled')
    number(49800)
    p.click('#config')
    p.set_input_files('#file0',ROOT/'examples/finance.csv')
    p.wait_for_selector('#error:visible')
    assert '合成示例' in p.inner_text('#error') and p.is_disabled('#analyze')
    p.click('#cancel')
    p.click('[data-mode=inner]')
    number(48500)
    p.click('[data-mode=left]')
    p.click('[data-tab=mm]')
    p.click('tr[data-index="0"]')
    assert '2 × 3 = 6' in p.inner_text('#body') and '母公司报表' in p.inner_text('#body')
    p.click('#back')
    p.click('#next')
    assert '11–20' in p.inner_text('#pager')
    p.fill('#query','000001')
    assert '共 1 组' in p.inner_text('#pager')
    p.click('#format')
    number(51000)
    p.click('#clear')
    p.click('#applyDemo')
    number(30000)
    assert '1,200' in p.inner_text('[data-tab=recovered]')
    p.click('[data-tab=recovered]')
    p.click('tr[data-index="0"]')
    assert '原先未匹配' in p.inner_text('#body')
    p.keyboard.press('Escape')
    p.click('#compare')
    assert '29,900' in p.inner_text('#body')
    p.keyboard.press('Escape')
    p.click('#export')
    assert '30,000' in download('#md')
    assert len(list(csv.reader(download('#recover').splitlines())))==1201
    assert len(list(csv.reader(download('#csv').splitlines())))==101
    p.keyboard.press('Escape')
    load(ROOT/'examples/finance.csv',ROOT/'examples/patents.csv')
    p.click('#analyze')
    number(14)
    p.click('[data-mode=inner]')
    number(9)
    assert '抵消' in p.inner_text('#headline')
    p.click('#editformat')
    p.click('#saveFormat')
    number(12)
    p.click('#editfilter')
    p.fill('#filterVal','合并报表')
    p.click('#saveFilter')
    p.click('#agg')
    number(6)
    assert '75.00%' in p.inner_text('#metrics')
    p.click('#config')
    p.select_option('#k1a','0')
    p.click('#analyze')
    assert '不能重复' in p.inner_text('#error')
    p.click('#cancel')
    local=Path(tmp)/'企业.csv'
    local.write_text('企业ID,年份\nA,2024\nB,2024\n',encoding='utf-8')
    load(local,local)
    assert p.locator('.pair').count()==2
    p.click('#rm0')
    assert p.is_visible('#timeOnly')
    p.click('#cancel')
    wb=Workbook()
    wb.active.title='无内容'
    for name,key in [('财务','股票代码'),('专利','证券代码')]:
        t=wb.create_sheet(name)
        t.append([key,'年份','金额'])
        t.append([1,2021,'<b>不解析为标签</b>'])
        t['A2'].number_format='000000'
    path=Path(tmp)/'两份表.xlsx'
    wb.save(path)
    p.click('#import')
    for i in (0,1):
        p.set_input_files('#file'+str(i),path)
        p.select_option('#page'+str(i),str(i+1))
    p.click('#analyze')
    number(1)
    assert '100.00%' in p.inner_text('#metrics')
    p.click('[data-tab=all]')
    assert '000001' in p.inner_text('#data')
    p.click('tr[data-index="0"]')
    assert '<b>不解析为标签</b>' in p.inner_text('#body')
    p.keyboard.press('Escape')
    p.click('#demo')
    number(49800)
    for width in (320,375,390,768,820,960,1024,1280,1440):
        p.set_viewport_size({'width':width,'height':850})
        assert p.evaluate('document.documentElement.scrollWidth')<=width, width
    assert not errors,errors
    assert not requests,requests
    browser.close()
    print('Chromium offline workflow, details, filter, export, CSV/XLSX, escaping, nine viewport sizes passed.')
