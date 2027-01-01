# ---- 前端构建阶段 ----
FROM node:22.22.0-alpine AS web
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 后端构建阶段 ----
# 把 TypeScript 编译成 dist/*.js：运行阶段不再需要 tsx / esbuild，
# 也不再保留 .ts 源码（体积与常驻内存都更小，启动更快）
FROM node:22.22.0-alpine AS api
WORKDIR /build
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npm run build

# ---- 应用运行阶段 ----
# Node 22.22 内置 node:sqlite（无需实验性启动参数）
FROM node:22.22.0-alpine
WORKDIR /app

# buildPfx（证书 PFX 下载 / PFX 部署）依赖 openssl CLI；unzip 用于证书包解压。
# 显式安装，避免依赖基础镜像的偶然内容（alpine 基础镜像不含 openssl）。
# 默认走官方源；国内构建可用 --build-arg APK_MIRROR=https://mirrors.aliyun.com 加速
ARG APK_MIRROR=https://dl-cdn.alpinelinux.org
RUN if [ "$APK_MIRROR" != "https://dl-cdn.alpinelinux.org" ]; then \
      sed -i "s#https://dl-cdn.alpinelinux.org#${APK_MIRROR}#g" /etc/apk/repositories; \
    fi \
    && apk add --no-cache openssl unzip

ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    PORT=8082 \
    DNSMGR_WEB_DIR=/app/web \
    DNSMGR_DATA_DIR=/app/data

# 后端生产依赖（不含 tsx / typescript 等开发依赖）
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
# 编译产物（含按模块相对路径读取的 sql / json 资源）
COPY --from=api /build/dist ./dist

# 前端构建产物
COPY --from=web /build/dist /app/web

RUN mkdir -p /app/data

# 运行阶段保持 root：既有部署的数据卷 /app/data/config.json 可能为 root 属主（0600），
# 改为非 root 会导致升级后读取失败（1Panel 曾因此回滚），且容器内 npm/缓存写入也依赖 root 权限。
EXPOSE 8082

# 直接运行编译后的 JS（单层 node 进程），不改变现有数据目录布局
CMD ["node", "dist/index.js"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8082/api/ready || exit 1
