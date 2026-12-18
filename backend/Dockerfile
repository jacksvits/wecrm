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
RUN npx prisma generate

EXPOSE 4000

CMD ["./entrypoint.sh"]
