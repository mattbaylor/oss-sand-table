# Virtual Oasis Mini — stdlib Python only, no dependencies.
FROM python:3.12-slim
WORKDIR /app
COPY emulator/ /app/emulator/
EXPOSE 8714
# Fast sim by default; set OASIS_REALTIME=1 for lifelike timing.
CMD ["python", "/app/emulator/oasis_table.py"]
