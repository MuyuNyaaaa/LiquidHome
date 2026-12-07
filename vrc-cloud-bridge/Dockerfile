FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATA_DIR=/data

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY bridge.py vrc_protocol.py ./

RUN useradd -m -u 10001 vrcbridge && install -d -m 0700 -o vrcbridge -g vrcbridge /data
USER vrcbridge

VOLUME ["/data"]

CMD ["python", "bridge.py", "run"]
