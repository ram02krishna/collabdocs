FROM python:3.12-slim
WORKDIR /app
COPY apps/ai/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY apps/ai/app ./app
RUN useradd --system app
USER app
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
