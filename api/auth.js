import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { neon } from '@neondatabase/serverless';

const COOKIE_NAME = 'logipagos_session';
const DURACION_SEGUNDOS = 60 * 60 * 12; // 12 horas

function hashSha256(texto) {
  return createHash('sha256').update(String(texto)).digest();
}

export function crearPasswordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const hashHex = createHash('sha256').update(`${salt}:${String(password)}`).digest('hex');
  return `${salt}:${hashHex}`;
}

export function verificarPasswordHash(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  const calculadoHex = createHash('sha256').update(`${salt}:${String(password)}`).digest('hex');
  const bufA = Buffer.from(originalHex, 'utf8');
  const bufB = Buffer.from(calculadoHex, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function firmarToken(payloadObj, secret) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const firma = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${firma}`;
}

export function leerCookieSesion(req) {
  const secret = process.env.APP_ACCESS_KEY;
  if (!secret) return null;

  const cookieHeader = req.headers?.cookie || '';
  const par = cookieHeader
    .split(';')
    .map(c => c.trim())
    .find(c => c.startsWith(`${COOKIE_NAME}=`));

  if (!par) return null;

  const token = par.slice(COOKIE_NAME.length + 1);
  const partes = token.split('.');
  if (partes.length !== 2) return null;

  const [payloadB64, firmaRecibida] = partes;
  const firmaEsperada = createHmac('sha256', secret).update(payloadB64).digest('base64url');

  const bufRecibida = Buffer.from(firmaRecibida, 'utf8');
  const bufEsperada = Buffer.from(firmaEsperada, 'utf8');
  if (bufRecibida.length !== bufEsperada.length || !timingSafeEqual(bufRecibida, bufEsperada)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || Date.now() >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function verificarAcceso(req, sql, { soloAdmin = false } = {}) {
  const sesion = leerCookieSesion(req);
  if (!sesion) {
    return { ok: false, status: 401, error: 'Sesión no válida o expirada. Inicie sesión nuevamente.' };
  }

  const esAdmin = sesion.rol === 'superadmin' || sesion.rol === 'admin';
  if (soloAdmin && !esAdmin) {
    return { ok: false, status: 403, error: 'Acceso denegado. Se requieren permisos de administrador.' };
  }

  // Verificar usuario en BD y estado de encendido/apagado del sistema
  if (sesion.rol !== 'superadmin' && sql) {
    const [usr] = await sql`
      SELECT id, activo, rol
      FROM usuarios
      WHERE id = ${sesion.id}
      LIMIT 1
    `;

    if (!usr || !usr.activo) {
      return { ok: false, status: 401, error: 'Su usuario fue eliminado o desactivado.' };
    }

    if (usr.rol !== 'admin') {
      const [cfg] = await sql`
        SELECT valor
        FROM configuracion_sistema
        WHERE clave = 'sistema_activo'
        LIMIT 1
      `;
      if (cfg && cfg.valor === 'false') {
        return {
          ok: false,
          status: 503,
          sistemaApagado: true,
          error: 'El sistema ha sido apagado temporalmente por el administrador.'
        };
      }
    }
  }

  return { ok: true, sesion };
}

export default async function handler(req, res) {
  const secret = process.env.APP_ACCESS_KEY;
  if (!secret) {
    return res.status(500).json({ error: 'Falta configurar la variable APP_ACCESS_KEY en Vercel.' });
  }

  const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;
  const esHttps = req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const flagsCookie = `Path=/; HttpOnly; SameSite=Strict${esHttps ? '; Secure' : ''}`;

  // ==================== VERIFICAR SESIÓN ACTIVA ====================
  if (req.method === 'GET') {
    const acceso = await verificarAcceso(req, sql);
    if (!acceso.ok) {
      return res.status(acceso.status).json({
        authenticated: false,
        error: acceso.error,
        sistemaApagado: Boolean(acceso.sistemaApagado)
      });
    }
    return res.status(200).json({ authenticated: true, user: acceso.sesion });
  }

  // ==================== INICIAR SESIÓN ====================
  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Ingrese su usuario y contraseña.' });
    }

    // 1. Acceso Maestro Superadmin (usuario: admin + APP_ACCESS_KEY)
    if (username.toLowerCase() === 'admin') {
      const coincideMaster = timingSafeEqual(hashSha256(password), hashSha256(secret));
      if (!coincideMaster) {
        return res.status(401).json({ error: 'Contraseña de administrador incorrecta.' });
      }

      const sesionData = {
        id: 0,
        username: 'admin',
        nombre: 'Administrador Principal',
        rol: 'superadmin',
        exp: Date.now() + DURACION_SEGUNDOS * 1000
      };
      const token = firmarToken(sesionData, secret);
      res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; Max-Age=${DURACION_SEGUNDOS}; ${flagsCookie}`);
      return res.status(200).json({ authenticated: true, user: sesionData });
    }

    // 2. Acceso de Usuarios Registrados en PostgreSQL
    if (!sql) {
      return res.status(500).json({ error: 'Falta configurar DATABASE_URL para validar usuarios.' });
    }

    const [usr] = await sql`
      SELECT id, username, nombre_completo, password_hash, rol, activo
      FROM usuarios
      WHERE LOWER(username) = LOWER(${username})
      LIMIT 1
    `;

    if (!usr || !verificarPasswordHash(password, usr.password_hash)) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    }

    if (!usr.activo) {
      return res.status(403).json({ error: 'Este usuario se encuentra desactivado.' });
    }

    // Si el sistema está apagado, solo los usuarios con rol 'admin' pueden entrar
    if (usr.rol !== 'admin') {
      const [cfg] = await sql`
        SELECT valor
        FROM configuracion_sistema
        WHERE clave = 'sistema_activo'
        LIMIT 1
      `;
      if (cfg && cfg.valor === 'false') {
        return res.status(503).json({
          error: 'El sistema se encuentra apagado temporalmente por el administrador.'
        });
      }
    }

    const sesionData = {
      id: usr.id,
      username: usr.username,
      nombre: usr.nombre_completo,
      rol: usr.rol,
      exp: Date.now() + DURACION_SEGUNDOS * 1000
    };
    const token = firmarToken(sesionData, secret);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; Max-Age=${DURACION_SEGUNDOS}; ${flagsCookie}`);
    return res.status(200).json({ authenticated: true, user: sesionData });
  }

  // ==================== CERRAR SESIÓN ====================
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Max-Age=0; ${flagsCookie}`);
    return res.status(200).json({ authenticated: false });
  }

  res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
  return res.status(405).json({ error: `Método ${req.method} no permitido.` });
}