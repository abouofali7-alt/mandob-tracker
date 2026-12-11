#!/usr/bin/env bash
# Quick VPS Setup Script for Ubuntu / Debian
set -e

echo "=== تحديث الحزم وتثبيت Node.js & Nginx & PM2 ==="
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx git

sudo npm install -g pm2

echo "=== تثبيت وبناء الواجهة الأمامية (Client) ==="
cd client
npm install
npm run build
cd ..

echo "=== تثبيت واعتماد الباك إند (Server) ==="
cd server
npm install --production
cd ..

echo "=== إعداد وتشغيل PM2 ==="
pm2 start deployment/ecosystem.config.js
pm2 save
pm2 startup

echo "=== تهيئة Nginx ==="
sudo cp deployment/nginx.conf /etc/nginx/sites-available/mandob-tracker
sudo ln -sf /etc/nginx/sites-available/mandob-tracker /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx

echo "=== تم التشغيل بنجاح! الموقع يعمل الآن على السيرفر ==="
