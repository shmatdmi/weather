import json, subprocess, urllib.request, urllib.error, base64
config=json.loads(subprocess.check_output(['docker','inspect','grafana']))[0]['Config']['Env']
env=dict(x.split('=',1) for x in config if '=' in x)
user=env.get('GF_SECURITY_ADMIN_USER','admin'); password=env.get('GF_SECURITY_ADMIN_PASSWORD','')
base='http://127.0.0.1:3000/api'
def request(path, method='GET', payload=None):
    headers={'Authorization':'Basic '+base64.b64encode((user+':'+password).encode()).decode(),'Content-Type':'application/json'}
    req=urllib.request.Request(base+path,data=None if payload is None else json.dumps(payload).encode(),headers=headers,method=method)
    with urllib.request.urlopen(req,timeout=15) as response: return json.load(response)
try:
    sources=request('/datasources')
    found=next((x for x in sources if x.get('type')=='loki' and x.get('url')=='http://loki:3100'),None)
    if found: print('Existing Loki data source:',found['name'],found['uid'])
    else:
        result=request('/datasources','POST',{'name':'Weather Loki','type':'loki','access':'proxy','url':'http://loki:3100','isDefault':False})
        found=result['datasource']; print('Created Loki data source:',found['name'],found['uid'])
    print('Health:',json.dumps(request('/datasources/uid/'+found['uid']+'/health'),ensure_ascii=False))
except urllib.error.HTTPError as e:
    print('Grafana API HTTP',e.code); raise SystemExit(1)
