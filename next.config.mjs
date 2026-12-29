/** @type {import('next').NextConfig} */
const nextConfig = {
  // StrictMode в dev перемонтирует эффекты: LiveKitRoom успел бы
  // подключиться, отключиться и снова подключиться с тем же identity.
  reactStrictMode: false,
};

export default nextConfig;
