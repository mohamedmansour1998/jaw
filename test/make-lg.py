import openpyxl, datetime, os, shutil
d='/tmp/lg'; shutil.rmtree(d, ignore_errors=True); shutil.rmtree('/tmp/lg-out', ignore_errors=True); os.makedirs(d+'/other')
wb=openpyxl.Workbook(); ws=wb.active; ws.title='يومي'
ws.append(['التاريخ','العنبر','النافق','العلف كجم','الدواء'])
for i,(dt,dead,feed) in enumerate([(datetime.date(2026,12,1),3,100),(datetime.date(2026,12,2),2,110)]):
    ws.append([dt,'1',dead,feed,None]); ws.cell(row=i+2,column=1).number_format='yyyy-mm-dd'
ws.append([datetime.date(2026,12,2),'2',5,90,None]); ws.cell(row=4,column=1).number_format='yyyy-mm-dd'
wb.save(d+'/records.xlsx')
wb=openpyxl.Workbook(); ws=wb.active; ws.title='s'
ws.append(['التاريخ','النافق']); ws.append([datetime.date(2026,12,1),3]); ws['A2'].number_format='yyyy-mm-dd'
ws.append(['الإجمالي','=SUM(B2:B2)']); wb.save(d+'/other/totals.xlsx')
open(d+'/other/csvonly.csv','w',encoding='utf-8').write('التاريخ,العنبر,النافق\n2026-12-01,A,4\n')
