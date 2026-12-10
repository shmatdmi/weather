import json,subprocess,urllib.request,urllib.parse
obj=json.loads(subprocess.check_output(['docker','inspect','monitoring-loki-loki-1']))[0]
ip=obj['NetworkSettings']['Networks']['monitoring']['IPAddress']
query='{job="mskweather",level="DEBUG"} | json | event="upstream_request"'
url='http://'+ip+':3100/loki/api/v1/query_range?'+urllib.parse.urlencode({'query':query,'limit':'100'})
with urllib.request.urlopen(url,timeout=10) as r: data=json.load(r)
entries=[json.loads(line) for stream in data['data']['result'] for _,line in stream['values']]
print('status:',data['status'],'upstream services:',sorted({x.get('service') for x in entries}),'records:',len(entries))
