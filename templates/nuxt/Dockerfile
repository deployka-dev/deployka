FROM node:20-alpine
WORKDIR /app
COPY package.json .
RUN npm install
COPY . .
RUN npm run build
ENV NITRO_PORT=8000 NITRO_HOST=0.0.0.0
EXPOSE 8000
CMD ["npm", "run", "start"]
