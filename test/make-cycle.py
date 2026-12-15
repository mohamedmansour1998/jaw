# فولدر تجريبي فيه صفوف كفاية عشان التحليل يستنتج الأعمدة (مش أقل من 5 قيم في العمود)
import openpyxl, datetime, os, shutil
d = '/tmp/cyc'
shutil.rmtree(d, ignore_errors=True)
os.makedirs(d)
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'يومي'
ws.append(['التاريخ', 'العنبر', 'النافق', 'العلف كجم'])
rows = [
    (datetime.date(2026, 12, 1), '1', 3, 100),
    (datetime.date(2026, 12, 1), '2', 2, 95),
    (datetime.date(2026, 12, 2), '1', 2, 110),
    (datetime.date(2026, 12, 2), '2', 4, 96),
    (datetime.date(2026, 12, 3), '1', 4, 112),
    (datetime.date(2026, 12, 3), '2', 1, 98),
    (datetime.date(2026, 12, 4), '1', 3, 115),
    (datetime.date(2026, 12, 4), '2', 3, 99),
]
for i, (dt, house, dead, feed) in enumerate(rows):
    ws.append([dt, house, dead, feed])
    ws.cell(row=i + 2, column=1).number_format = 'yyyy-mm-dd'
wb.save(d + '/records.xlsx')
with open(d + '/weights.csv', 'w', encoding='utf-8') as f:
    f.write('العنبر,العمر,الوزن (جم)\n')
    for house, base in (('1', 1250), ('2', 1200)):
        for age, w0 in ((7, 180), (14, 480), (21, 850), (28, base)):
            for k in range(5):
                f.write(f'{house},{age},{w0 + k * 10}\n')
