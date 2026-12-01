import { put } from '@vercel/blob';
import { neon } from '@neondatabase/serverless';
import { verificarAcceso } from './auth.js';

export const config = {
  api: {
    bodyParser: false
  }
};

const EXTENSIONES_PERMITIDAS = new Set(['.pdf', '.png', '.jpg', '.jpeg']);
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  }

  const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;
  const acceso = await verificarAcceso(req, sql);
  if (!acceso.ok) {
    return res.status(acceso.status).json({ error: acceso.error, sistemaApagado: Boolean(acceso.sistemaApagado) });
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(500).json({ error: 'Falta configurar BLOB_READ_WRITE_TOKEN en Vercel.' });
  }

  try {
    const urlObj = new URL(req.url, 'http://localhost');
    const nombreOriginal = (urlObj.searchParams.get('filename') || 'comprobante.pdf').trim();
    const ext = nombreOriginal.slice(nombreOriginal.lastIndexOf('.')).toLowerCase();

    if (!EXTENSIONES_PERMITIDAS.has(ext)) {
      return res.status(400).json({ error: 'Formato no permitido. Use PDF, PNG o JPG.' });
    }

    const contentLength = parseInt(req.headers['content-length'] || '0', 10);
    if (contentLength > MAX_BYTES) {
      return res.status(413).json({ error: 'El comprobante supera el límite máximo de 10 MB.' });
    }

    const nombreLimpio = nombreOriginal.replace(/[^a-zA-Z0-9._-]/g, '_');
    const rutaBlob = `comprobantes/${Date.now()}-${nombreLimpio}`;
    const contentType = req.headers['content-type'] || 'application/octet-stream';

    const blob = await put(rutaBlob, req, {
      access: 'public',
      contentType
    });

    return res.status(201).json({
      comprobanteNombre: nombreOriginal,
      comprobanteUrl: blob.url
    });
  } catch (error) {
    console.error('Error en /api/upload:', error);
    return res.status(500).json({ error: 'No se pudo subir el comprobante.', detalle: error.message });
  }
}