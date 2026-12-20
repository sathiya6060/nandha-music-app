import pathlib
q=pathlib.Path('src/lib/__tests__/clsReserves.test.js'); t=q.read_text(); t=t.replace('.detail-head{min-height:160px}','.detail-head{min-height:184px}'); q.write_text(t); print('ok')
pathlib.Path('fix185.py').unlink(missing_ok=True)
