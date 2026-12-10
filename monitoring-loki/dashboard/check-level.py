import json,subprocess,urllib.request,urllib.parse
p='/opt/dcomp/monitoring/grafana/weather-dashboards/weather-logs.json'
d=json.load(open(p,encoding='utf-8'))
v=d['templating']['list'][0]
assert v['name']=='level' and all('${level:regex}' in panel['targets'][0]['expr'] for panel in d['panels'])
obj=json.loads(subprocess.check_output(['docker','inspect','monitoring-loki-loki-1']))[0]
ip=obj['NetworkSettings']['Networks']['monitoring']['IPAddress']
for level in ['.*','DEBUG','ERROR','DEBUG|INFO']:
    q='{job="mskweather",level=~"'+level+'"} | json | line_format `{{if .message}}{{.message}}{{else}}{{__line__}}{{end}}`'
    url='http://'+ip+':3100/loki/api/v1/query_range?'+urllib.parse.urlencode({'query':q,'limit':'3'})
    with urllib.request.urlopen(url,timeout=10) as r: result=json.load(r)
    print(level,result['status'])
print('Dashboard variable configured:',v['name'])
