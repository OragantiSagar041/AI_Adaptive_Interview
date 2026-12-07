# Build stage
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=https://hireiq.co.in/api
ARG VITE_API_BASE_URL=$VITE_API_URL
ARG VITE_LIVEKIT_URL=
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_LIVEKIT_URL=$VITE_LIVEKIT_URL

RUN npm run build

# Production stage
FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
# Strip any Windows UTF-8 BOM if present and validate configuration
RUN sed -i '1s/^\xEF\xBB\xBF//' /etc/nginx/conf.d/default.conf && nginx -t
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
