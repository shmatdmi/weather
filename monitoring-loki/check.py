import json,subprocess,urllib.request,urllib.parse,sqlite3
obj=json.loads(subprocess.check_output(['docker','inspect','monitoring-loki-loki-1']))[0]
ip=obj['NetworkSettings']['Networks']['monitoring']['IPAddress']
url='http://'+ip+':3100/loki/api/v1/query_range?'+urllib.parse.urlencode({'query':'{job="mskweather"}','limit':'5'})
with urllib.request.urlopen(url,timeout=10) as r: data=json.load(r)
streams=data.get('data',{}).get('result',[])
print('Loki query status:',data['status'],'streams:',len(streams),'entries:',sum(len(x['values']) for x in streams))
con=sqlite3.connect('file:/opt/dcomp/monitoring/grafana/data/grafana.db?mode=ro',uri=True)
print('Grafana datasource:',con.execute("select name,type,url from data_source where uid=?",('weather-loki',)).fetchall())
