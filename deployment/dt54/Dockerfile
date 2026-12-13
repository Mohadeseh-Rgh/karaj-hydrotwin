FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 KAHT_ROOT=/app
WORKDIR /app
COPY runtime/DT50_API/requirements_api.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && useradd -r -u 10001 appuser
COPY runtime/ /app/
COPY secure_server.py /app/secure_server.py
USER 10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3)"
CMD ["python","-m","uvicorn","secure_server:app","--host","0.0.0.0","--port","8000","--no-proxy-headers","--limit-concurrency","32"]
