CREATE DATABASE IF NOT EXISTS tuki_bikes
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE tuki_bikes;
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE IF NOT EXISTS rol (
  id_rol VARCHAR(30) NOT NULL,
  codigo_rol VARCHAR(30) NOT NULL,
  nombre_rol VARCHAR(80) NOT NULL,
  PRIMARY KEY (id_rol),
  UNIQUE KEY uq_rol_codigo (codigo_rol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS estado_pedido (
  id_estado VARCHAR(30) NOT NULL,
  codigo_estado VARCHAR(30) NOT NULL,
  nombre_estado VARCHAR(80) NOT NULL,
  PRIMARY KEY (id_estado),
  UNIQUE KEY uq_estado_pedido_codigo (codigo_estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categoria (
  id_categoria VARCHAR(60) NOT NULL,
  nombre_categoria VARCHAR(100) NOT NULL,
  PRIMARY KEY (id_categoria),
  UNIQUE KEY uq_categoria_nombre (nombre_categoria)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS marca (
  id_marca VARCHAR(60) NOT NULL,
  nombre_marca VARCHAR(100) NOT NULL,
  PRIMARY KEY (id_marca),
  UNIQUE KEY uq_marca_nombre (nombre_marca)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS usuario (
  id_usuario VARCHAR(80) NOT NULL,
  id_rol VARCHAR(30) NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  correo VARCHAR(254) NOT NULL,
  clave_hash VARCHAR(128) NOT NULL,
  sal_contrasena VARCHAR(255) NOT NULL,
  iteraciones_contrasena INT UNSIGNED NOT NULL DEFAULT 1,
  documento VARCHAR(20) NULL,
  direccion_ciudad VARCHAR(100) NULL,
  estado_cuenta ENUM('pending','active','inactive') NOT NULL DEFAULT 'pending',
  fecha_registro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_acceso DATETIME NULL,
  PRIMARY KEY (id_usuario),
  UNIQUE KEY uq_usuario_correo (correo),
  UNIQUE KEY uq_usuario_documento (documento),
  KEY idx_usuario_rol (id_rol),
  CONSTRAINT fk_usuario_rol FOREIGN KEY (id_rol)
    REFERENCES rol(id_rol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS token (
  id_token VARCHAR(100) NOT NULL,
  id_usuario VARCHAR(80) NOT NULL,
  tipo ENUM('sesion','verificacion','restablecimiento') NOT NULL,
  token_hash CHAR(64) NOT NULL,
  fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_expiracion DATETIME NOT NULL,
  fecha_uso DATETIME NULL,
  PRIMARY KEY (id_token),
  UNIQUE KEY uq_token_hash (token_hash),
  KEY idx_token_usuario_tipo (id_usuario, tipo),
  KEY idx_token_vencimiento (fecha_expiracion),
  CONSTRAINT fk_token_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id_usuario) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS producto (
  id_producto VARCHAR(50) NOT NULL,
  id_categoria VARCHAR(60) NOT NULL,
  id_marca VARCHAR(60) NOT NULL,
  nombre VARCHAR(180) NOT NULL,
  descripcion TEXT NOT NULL,
  material TEXT NULL,
  imagen VARCHAR(500) NOT NULL,
  imagenes_adicionales_json LONGTEXT NOT NULL,
  especificaciones_json LONGTEXT NOT NULL,
  precio DECIMAL(12,0) UNSIGNED NOT NULL,
  precio_anterior DECIMAL(12,0) UNSIGNED NULL,
  tipo_promocion ENUM('percentage','special_price') NULL,
  porcentaje_descuento DECIMAL(5,2) NULL,
  precio_especial DECIMAL(12,0) UNSIGNED NULL,
  fecha_inicio_promocion DATE NULL,
  fecha_fin_promocion DATE NULL,
  existencias INT UNSIGNED NOT NULL DEFAULT 0,
  stock_minimo INT UNSIGNED NOT NULL DEFAULT 0,
  estado_producto TINYINT(1) NOT NULL DEFAULT 1,
  disponibilidad TINYINT(1) GENERATED ALWAYS AS (estado_producto = 1 AND existencias > 0) STORED,
  vendidos INT UNSIGNED NOT NULL DEFAULT 0,
  valoracion DECIMAL(3,1) NOT NULL DEFAULT 0.0,
  cantidad_valoraciones INT UNSIGNED NOT NULL DEFAULT 0,
  fecha_registro DATETIME NULL,
  fecha_actualizacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_producto),
  KEY idx_producto_categoria (id_categoria),
  KEY idx_producto_marca (id_marca),
  KEY idx_producto_estado_categoria (estado_producto, id_categoria),
  KEY idx_producto_nombre (nombre),
  CONSTRAINT fk_producto_categoria FOREIGN KEY (id_categoria)
    REFERENCES categoria(id_categoria),
  CONSTRAINT fk_producto_marca FOREIGN KEY (id_marca)
    REFERENCES marca(id_marca)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS pedido (
  id_pedido VARCHAR(80) NOT NULL,
  id_usuario VARCHAR(80) NOT NULL,
  id_estado VARCHAR(30) NOT NULL,
  numero_pedido VARCHAR(80) NOT NULL,
  fecha_pedido DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_actualizacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  subtotal DECIMAL(12,0) UNSIGNED NOT NULL DEFAULT 0,
  costo_envio DECIMAL(12,0) UNSIGNED NOT NULL DEFAULT 0,
  total DECIMAL(12,0) UNSIGNED NOT NULL,
  metodo_pago VARCHAR(50) NOT NULL DEFAULT 'TARJETA',
  estado_pago ENUM('Pendiente','Aprobado','Rechazado') NOT NULL DEFAULT 'Pendiente',
  codigo_transaccion VARCHAR(100) NULL,
  nombre_recibe VARCHAR(150) NULL,
  correo_recibe VARCHAR(254) NULL,
  telefono_recibe VARCHAR(30) NULL,
  ciudad VARCHAR(100) NULL,
  direccion_barrio VARCHAR(120) NULL,
  direccion_detalle VARCHAR(255) NULL,
  direccion_casa VARCHAR(255) NULL,
  mensaje_contacto VARCHAR(1000) NULL,
  PRIMARY KEY (id_pedido),
  UNIQUE KEY uq_pedido_numero (numero_pedido),
  KEY idx_pedido_usuario_fecha (id_usuario, fecha_pedido),
  KEY idx_pedido_estado (id_estado),
  CONSTRAINT fk_pedido_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id_usuario),
  CONSTRAINT fk_pedido_estado FOREIGN KEY (id_estado)
    REFERENCES estado_pedido(id_estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS detalle_pedido (
  id_pedido VARCHAR(80) NOT NULL,
  id_producto VARCHAR(50) NOT NULL,
  nombre_producto VARCHAR(180) NOT NULL,
  cantidad INT UNSIGNED NOT NULL,
  precio_unitario DECIMAL(12,0) UNSIGNED NOT NULL,
  subtotal DECIMAL(12,0) UNSIGNED NOT NULL,
  PRIMARY KEY (id_pedido, id_producto),
  KEY idx_detalle_producto (id_producto),
  CONSTRAINT fk_detalle_pedido FOREIGN KEY (id_pedido)
    REFERENCES pedido(id_pedido) ON DELETE CASCADE,
  CONSTRAINT fk_detalle_producto FOREIGN KEY (id_producto)
    REFERENCES producto(id_producto)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pago (
  id_pago VARCHAR(100) NOT NULL,
  id_pedido VARCHAR(80) NOT NULL,
  fecha_pago DATETIME NULL,
  valor_pago DECIMAL(12,0) UNSIGNED NOT NULL,
  metodo_pago VARCHAR(50) NOT NULL,
  estado_pago ENUM('Pendiente','Aprobado','Rechazado') NOT NULL DEFAULT 'Pendiente',
  codigo_transaccion VARCHAR(100) NULL,
  PRIMARY KEY (id_pago),
  UNIQUE KEY uq_pago_pedido (id_pedido),
  CONSTRAINT fk_pago_pedido FOREIGN KEY (id_pedido)
    REFERENCES pedido(id_pedido) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS carrito (
  id_usuario VARCHAR(80) NOT NULL,
  id_producto VARCHAR(50) NOT NULL,
  cantidad INT UNSIGNED NOT NULL,
  precio_guardado DECIMAL(12,0) UNSIGNED NOT NULL,
  fecha_actualizacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario, id_producto),
  CONSTRAINT fk_carrito_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id_usuario) ON DELETE CASCADE,
  CONSTRAINT fk_carrito_producto FOREIGN KEY (id_producto)
    REFERENCES producto(id_producto)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resena (
  id_resena VARCHAR(80) NOT NULL,
  id_producto VARCHAR(50) NOT NULL,
  id_usuario VARCHAR(80) NOT NULL,
  nombre_usuario VARCHAR(150) NOT NULL,
  calificacion TINYINT UNSIGNED NOT NULL,
  comentario TEXT NOT NULL,
  multimedia_json LONGTEXT NOT NULL,
  fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_resena),
  UNIQUE KEY uq_resena_producto_usuario (id_producto, id_usuario),
  KEY idx_resena_producto_fecha (id_producto, fecha_creacion),
  CONSTRAINT fk_resena_producto FOREIGN KEY (id_producto)
    REFERENCES producto(id_producto) ON DELETE CASCADE,
  CONSTRAINT fk_resena_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id_usuario) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mensaje_contacto (
  id_mensaje VARCHAR(80) NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  correo VARCHAR(254) NOT NULL,
  mensaje VARCHAR(1000) NOT NULL,
  fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_mensaje),
  KEY idx_mensaje_fecha (fecha_creacion)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS limite_solicitud (
  grupo VARCHAR(191) NOT NULL,
  cantidad INT UNSIGNED NOT NULL DEFAULT 0,
  reinicio_en BIGINT NOT NULL,
  PRIMARY KEY (grupo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS resumen_ia (
  id_producto VARCHAR(50) NOT NULL,
  resumen_json LONGTEXT NOT NULL,
  fecha_actualizacion_producto DATETIME NOT NULL,
  fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_producto),
  CONSTRAINT fk_resumen_ia_producto FOREIGN KEY (id_producto)
    REFERENCES producto(id_producto) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cache_busqueda_web_ia (
  clave_cache VARCHAR(191) NOT NULL,
  respuesta_json LONGTEXT NOT NULL,
  fecha_expiracion DATETIME NOT NULL,
  fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (clave_cache),
  KEY idx_cache_busqueda_expiracion (fecha_expiracion)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Valores iniciales de los catalogos.
INSERT INTO rol (id_rol,codigo_rol,nombre_rol) VALUES
  ('rol_cliente','customer','Cliente'),
  ('rol_admin','admin','Administrador')
ON DUPLICATE KEY UPDATE nombre_rol=VALUES(nombre_rol);

INSERT INTO estado_pedido (id_estado,codigo_estado,nombre_estado) VALUES
  ('pending','pending','Pendiente'),
  ('confirmed','confirmed','Confirmado'),
  ('shipped','shipped','Enviado'),
  ('delivered','delivered','Entregado'),
  ('cancelled','cancelled','Cancelado')
ON DUPLICATE KEY UPDATE nombre_estado=VALUES(nombre_estado);

INSERT INTO categoria (id_categoria,nombre_categoria) VALUES
  ('cat_mountain','Mountain'),
  ('cat_road','Road'),
  ('cat_electric','Electric'),
  ('cat_urban','Urban'),
  ('cat_components','Components'),
  ('cat_clothing','Clothing'),
  ('cat_accessories','Accessories')
ON DUPLICATE KEY UPDATE nombre_categoria=VALUES(nombre_categoria);

INSERT INTO marca (id_marca,nombre_marca) VALUES
  ('mar_trek','Trek'),
  ('mar_specialized','Specialized'),
  ('mar_cannondale','Cannondale'),
  ('mar_canyon','Canyon'),
  ('mar_rad_power','Rad Power'),
  ('mar_giro','Giro'),
  ('mar_pearl_izumi','Pearl Izumi'),
  ('mar_maxxis','Maxxis'),
  ('mar_tuki','TUKI'),
  ('mar_castelli','Castelli'),
  ('mar_shimano','Shimano')
ON DUPLICATE KEY UPDATE nombre_marca=VALUES(nombre_marca);

-- El backend inserta el catalogo de 13 productos y las cuentas de prueba
-- automaticamente si las tablas estan vacias.
-- Administrador inicial:
-- Correo: admints@tukibikes.com
-- Contrasena: Tuk1B1k3S4DM1n!
-- Cuentas de prueba: contrasena BikeStore2026!
