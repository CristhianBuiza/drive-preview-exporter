# Drive Preview Exporter

Extensión para Chrome que convierte las páginas de una vista previa de Google Drive en un PDF de imágenes, un ZIP con los PNG o imágenes PNG individuales. Puedes exportar el documento abierto o procesar varios enlaces en orden.

**[Instalar desde Chrome Web Store](https://chromewebstore.google.com/detail/drive-preview-exporter/iaonhnpofjhckholghkdpgnphbaahfkl)**

## Instalación local

1. Descarga y descomprime el ZIP de [la última versión](https://github.com/CristhianBuiza/drive-preview-exporter/releases/latest).
2. En Chrome 116 o posterior, abre `chrome://extensions` y activa el modo de desarrollador.
3. Elige **Cargar descomprimida** y selecciona la carpeta que contiene `manifest.json`.

## Uso

Abre la vista previa de un documento que tengas autorización para copiar. Espera a que se vea la primera página, pulsa el icono de la extensión y elige el formato, la calidad y la carpeta de destino. Para PDF también puedes ajustar el papel y la orientación. Pulsa **Exportar**.

Para procesar varios documentos, abre **Lista de URLs**, pega un enlace por línea y mantén visible la ventana de trabajo. Puedes cancelar desde el panel. La extensión recuerda la lista hasta que la borres.

La calidad depende de las imágenes disponibles en el visor. El PDF generado puede perder la selección de texto, los enlaces y otras propiedades del original. Respeta las restricciones del propietario. Proyecto independiente de Google.

## Desarrollo

Con Node.js 24 y npm, ejecuta `npm ci`, `npm run typecheck`, `npm test` y `npm run build`. Carga la carpeta `dist` en Chrome. Para recompilar al editar usa `npm run watch`.

[Privacidad y permisos](PRIVACY.md) · [Reportar un problema](https://github.com/CristhianBuiza/drive-preview-exporter/issues)
