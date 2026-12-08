FROM python:3.12-alpine
WORKDIR /app
COPY server.py products.json ./
USER nobody
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://127.0.0.1:8000/api/health || exit 1
CMD ["python", "-u", "server.py"]
