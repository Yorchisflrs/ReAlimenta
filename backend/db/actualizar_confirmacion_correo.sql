CREATE TABLE IF NOT EXISTS `confirmaciones_correo` (
  `id_usuario` int(11) NOT NULL,
  `correo` varchar(150) NOT NULL,
  `token_hash` char(64) NOT NULL,
  `vence` datetime NOT NULL,
  `creado` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_usuario`),
  UNIQUE KEY `confirmaciones_correo_hash` (`token_hash`),
  CONSTRAINT `confirmaciones_correo_usuario_fk` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id_usuario`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
