from pathlib import Path
import shutil
p=Path('/opt/dcomp/monitoring/docker-compose.yml')
s=p.read_text()
old='      - ./grafana/data:/var/lib/grafana'
new=old+'\n      - ./grafana/provisioning/weather-loki.yaml:/etc/grafana/provisioning/datasources/weather-loki.yaml:ro'
if new not in s:
    if s.count(old)!=1: raise SystemExit('Grafana volume line is unexpected; no changes made')
    shutil.copy2(p, str(p)+'.before-weather-loki')
    p.write_text(s.replace(old,new))
