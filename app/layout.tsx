import type { Metadata } from 'next';

import './globals.css';

export const metadata: Metadata = {
  title: '近水平地层水压力计算工作台',
  description: '稳态水头、承压作用长度、参数敏感性与空间 K(x) 实时计算。',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
