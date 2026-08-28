import type { Metadata } from 'next';

import './globals.css';

const siteUrl =
  process.env.GITHUB_PAGES_SITE_URL ??
  'https://near-horizontal-water-pressure-lab.xiaofeng97.chatgpt.site';
const socialImageUrl = `${siteUrl.replace(/\/$/, '')}/og.png`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: '近水平地层水压力计算工作台',
  description: '稳态水头、承压作用长度、参数敏感性与空间 K(x) 实时计算。',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: '近水平地层水压力计算工作台',
    description: '稳态剖面、参数敏感性与空间 K(x) 的交互式计算工作台。',
    type: 'website',
    images: [
      {
        url: socialImageUrl,
        width: 1200,
        height: 630,
        alt: '近水平地层水压力计算工作台预览',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: '近水平地层水压力计算工作台',
    description: '稳态剖面、参数敏感性与空间 K(x) 的交互式计算工作台。',
    images: [socialImageUrl],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
