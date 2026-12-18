FROM node:22-slim

WORKDIR /app

# Не прерывать сборку/запуск при недоступности только checksum-файлов Prisma.
# Сами engine-файлы по-прежнему скачиваются и проверяются Prisma штатно.
ENV PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1

RUN apt-get update -o Acquire::ForceIPv4=true -qq && apt-get install -y -o Acquire::ForceIPv4=true -qq --no-install-recommends openssl wget ffmpeg ca-certificates fonts-liberation fonts-dejavu-core poppler-utils nfs-common libreoffice-writer nsis && rm -rf /var/lib/apt/lists/*

# Устанавливаем сертификаты Минцифры (требуются для API MAX)
# Файлы .cer на gu-st.ru уже в PEM-формате (Base64), просто копируем как .crt
RUN wget -q https://gu-st.ru/content/Other/doc/russian_trusted_root_ca.cer -O /usr/local/share/ca-certificates/russian_trusted_root_ca.crt &&     wget -q https://gu-st.ru/content/Other/doc/russian_trusted_sub_ca.cer -O /usr/local/share/ca-certificates/russian_trusted_sub_ca.crt &&     update-ca-certificates

COPY package*.json ./
RUN npm ci

COPY . .
RUN mkdir -p /app/uploads

# CI заранее скачивает Linux engines на GitHub Runner и передаёт их на сервер.
# Каталог привязан к версии Prisma, чтобы после обновления не использовать старый engine.
RUN engine_version="$(node -p "require('./node_modules/@prisma/engines-version').enginesVersion")" && \
    engine_dir="prisma/engines/$engine_version" && \
    if [ -s "$engine_dir/schema-engine-debian-openssl-3.0.x" ] && [ -s "$engine_dir/libquery_engine-debian-openssl-3.0.x.so.node" ]; then \
        cp "$engine_dir/schema-engine-debian-openssl-3.0.x" "$engine_dir/libquery_engine-debian-openssl-3.0.x.so.node" node_modules/@prisma/engines/ && \
        chmod 755 node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x && \
        echo "Using pre-downloaded Prisma engines: $engine_version"; \
    else \
        echo "Pre-downloaded Prisma engines not found; using Prisma download"; \
    fi
# Явные существующие пути отключают повторное скачивание уже переданных engines.
ENV PRISMA_QUERY_ENGINE_LIBRARY=/app/node_modules/@prisma/engines/libquery_engine-debian-openssl-3.0.x.so.node \
    PRISMA_SCHEMA_ENGINE_BINARY=/app/node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x
RUN npx prisma generate

EXPOSE 4000

CMD ["./entrypoint.sh"]
