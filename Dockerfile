FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TZ=Europe/Prague
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY web web
COPY backend backend
WORKDIR /app/backend
EXPOSE 8000
CMD ["python", "-m", "hnizdo", "serve"]
