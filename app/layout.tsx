import './globals.css'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import ChunkErrorHandler from '@/components/ChunkErrorHandler'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'El Vestier - Sistema de Recibos y Control',
  description: 'Aplicación de gestión de recibos, prendas y stickers para El Vestier',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="es">
      <body className={inter.className}>
        <ChunkErrorHandler />
        {children}
      </body>
    </html>
  )
}
