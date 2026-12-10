import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ChordSketch — Pianist Reharmonization & Handwritten Lead Sheet Studio',
  description:
    'Sketch handwritten chords directly above lyrics, convert with multimodal Vision AI, align zero-drift voicings, branch passes, transpose keys, and print 1-page PDF sheets.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Serif:wght@600;700&family=JetBrains+Mono:ital,wght@0,400;0,500;0,600;0,700;1,500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
