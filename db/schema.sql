-- ============================================================================
-- LogiPagos | Esquema Relacional Completo para Neon PostgreSQL
-- Ubicación en repositorio: db/schema.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS facilitadores (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(20) UNIQUE NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  telefono VARCHAR(30) NOT NULL,
  origen VARCHAR(100) NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clientes (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(20) UNIQUE NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  zona VARCHAR(120) NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS acciones_formacion (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(20) UNIQUE NOT NULL,
  nombre VARCHAR(180) NOT NULL,
  duracion VARCHAR(60) NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expedientes (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(20) UNIQUE NOT NULL,
  fecha_asignacion DATE NOT NULL,
  facilitador_id INT NOT NULL REFERENCES facilitadores(id) ON UPDATE CASCADE,
  accion_id INT NOT NULL REFERENCES acciones_formacion(id) ON UPDATE CASCADE,
  cliente_id INT NOT NULL REFERENCES clientes(id) ON UPDATE CASCADE,
  lugar VARCHAR(150) NOT NULL,
  comprobante_nombre VARCHAR(255) NOT NULL DEFAULT '',
  comprobante_url TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expediente_segmentos (
  id SERIAL PRIMARY KEY,
  expediente_id INT NOT NULL REFERENCES expedientes(id) ON DELETE CASCADE,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('traslado', 'hospedaje', 'viaticos', 'alimentacion')),
  detalle VARCHAR(255) NOT NULL DEFAULT '',
  chofer VARCHAR(120) NOT NULL DEFAULT '',
  fecha_inicio DATE,
  fecha_fin DATE,
  datos_extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  costo NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (costo >= 0),
  estatus VARCHAR(20) NOT NULL DEFAULT 'Pendiente' CHECK (estatus IN ('Pendiente', 'En Proceso', 'Pagado')),
  UNIQUE (expediente_id, tipo)
);

CREATE TABLE IF NOT EXISTS movimientos (
  id SERIAL PRIMARY KEY,
  fecha_hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  facilitador VARCHAR(120) NOT NULL,
  cliente VARCHAR(120) NOT NULL,
  segmento VARCHAR(40) NOT NULL,
  accion TEXT NOT NULL,
  monto NUMERIC(12, 2) NOT NULL DEFAULT 0.00
);

-- ============================================================================
-- Tablas de Administración: Usuarios y Control de Encendido/Apagado del Sistema
-- ============================================================================

CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  username VARCHAR(60) UNIQUE NOT NULL,
  nombre_completo VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  rol VARCHAR(20) NOT NULL DEFAULT 'operador' CHECK (rol IN ('operador', 'admin')),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS configuracion_sistema (
  clave VARCHAR(60) PRIMARY KEY,
  valor TEXT NOT NULL,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO configuracion_sistema (clave, valor)
VALUES ('sistema_activo', 'true')
ON CONFLICT (clave) DO NOTHING;

-- Índices para consultas rápidas
CREATE INDEX IF NOT EXISTS idx_expedientes_fecha ON expedientes(fecha_asignacion DESC);
CREATE INDEX IF NOT EXISTS idx_expedientes_facilitador ON expedientes(facilitador_id);
CREATE INDEX IF NOT EXISTS idx_expedientes_cliente ON expedientes(cliente_id);
CREATE INDEX IF NOT EXISTS idx_segmentos_expediente ON expediente_segmentos(expediente_id);
CREATE INDEX IF NOT EXISTS idx_movimientos_fecha ON movimientos(fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_usuarios_username ON usuarios(LOWER(username));

-- ============================================================================
-- Precarga de Catálogos Maestros Iniciales
-- ============================================================================

INSERT INTO facilitadores (codigo, nombre, telefono, origen) VALUES
  ('FAC-01', 'Ing. Carlos Mendoza', '0414-8421590', 'El Tigre'),
  ('FAC-02', 'Lcda. Mariana Rojas', '0424-9183402', 'Maturín'),
  ('FAC-03', 'Ing. Roberto Salazar', '0412-6507741', 'Anaco'),
  ('FAC-04', 'Ing. Patricia Gómez', '0416-7832194', 'Puerto Ordaz')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO clientes (codigo, nombre, zona) VALUES
  ('CLI-01', 'Weatherford', 'Anaco / El Tigre'),
  ('CLI-02', 'ENI', 'San José de Guanipa'),
  ('CLI-03', 'Cecainca', 'El Tigre'),
  ('CLI-04', 'Ingonca', 'Puerto Ordaz / Maturín')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO acciones_formacion (codigo, nombre, duracion) VALUES
  ('ACC-01', 'Certificación en Seguridad de Taladros', '24 horas'),
  ('ACC-02', 'Liderazgo y Supervisión de Cuadrillas', '16 horas'),
  ('ACC-03', 'Permisos de Trabajo y Análisis de Riesgos (ART)', '16 horas'),
  ('ACC-04', 'Operaciones Seguras con Montacargas', '20 horas')
ON CONFLICT (codigo) DO NOTHING;