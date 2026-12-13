from pathlib import Path
import os,sys,base64,hmac
from fastapi.responses import JSONResponse,RedirectResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
P=Path(os.environ.get('KAHT_ROOT','/app')).resolve()
user=os.environ.get('KAHT_USER','')
password=os.environ.get('KAHT_PASSWORD','')
if not user or ':' in user or len(password)<20 or password.startswith('REPLACE_WITH_'):
 raise RuntimeError('KAHT_USER and KAHT_PASSWORD (at least 20 characters) required')
sys.path.insert(0,str(P/'DT53_MONITORING'))
from monitoring_server import app
app.add_middleware(TrustedHostMiddleware,allowed_hosts=os.environ.get('KAHT_ALLOWED_HOSTS','localhost,127.0.0.1').split(','))
@app.middleware('http')
async def secure(request,call_next):
 if request.url.path=='/healthz':
  response=JSONResponse({'status':'ok','mode':'research_shadow'})
 else:
  valid=False
  try:
   scheme,token=request.headers.get('authorization','').split(' ',1)
   if scheme.lower()=='basic':
    value=base64.b64decode(token,validate=True)
    valid=hmac.compare_digest(value,(user+':'+password).encode())
  except (ValueError,UnicodeError):pass
  if not valid:
   response=JSONResponse({'detail':'Authentication required'},status_code=401,headers={'WWW-Authenticate':'Basic realm="Karaj HydroTwin", charset="UTF-8"'})
  elif request.method not in ('GET','HEAD'):
   response=JSONResponse({'detail':'Read-only research service'},status_code=405,headers={'Allow':'GET, HEAD'})
  else:
   response=await call_next(request)
 response.headers['Cache-Control']='no-store'
 response.headers['X-Content-Type-Options']='nosniff'
 response.headers['X-Frame-Options']='DENY'
 response.headers['Referrer-Policy']='no-referrer'
 response.headers['Permissions-Policy']='geolocation=(), camera=(), microphone=()'
 # Plotly and inherited dashboard use local scripts and inline script/style.
 # Swagger uses remote CDN, so serve schema instead of executable external assets.
 response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
 return response
@app.get('/',include_in_schema=False)
def index():return RedirectResponse('/monitoring-dashboard')
