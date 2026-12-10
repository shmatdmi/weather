from pathlib import Path
p=Path('/opt/dcomp/monitoring/grafana/weather-dashboards/weather-logs.json')
p.write_text(p.read_text(encoding='utf-8-sig'),encoding='utf-8')
