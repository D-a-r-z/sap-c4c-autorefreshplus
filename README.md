# SAP C4C - Auto-refresh Plus

Script para Tampermonkey que añade autorrefresco y ajustes visuales en la vista de tickets de SAP Cloud for Customer (C4C).

## Funciones principales

- Autorrefresco configurable: añade controles a la derecha de la barra superior (cuenta atrás clicable para refrescar, selector de tiempo y botón de pausa).
- Filtro LEER: botón para activar o quitar el filtro de "Observaciones Planificador", con indicador de estado activo y sin borrar los demás filtros.
- Total y última actualización: muestra junto a LEER los casos de la vista, el último cambio (▲ o ▼) y la fecha y hora de la última actualización.
- Alertas de casos: avisa con sonido si el total sube o baja y, si entra un caso CM- nuevo, resalta su fila y lo indica en el título de la pestaña. La campana silencia el sonido. Para detectar casos nuevos hay que estar en la página 1, con la lista ordenada por "Creado el" y los más recientes arriba.
- Pausa automática: el contador se pausa de forma automática al entrar al detalle de un ticket o al escribir en un campo, para no perder cambios ni cerrar pantallas.
- Badges de prioridad uniformes: iguala el ancho de las etiquetas de prioridad para que mantengan un diseño consistente.
- Columna Nivel: renombra la columna de prioridad de procesamiento a "Nivel" y centra su texto, permitiendo ajustar su tamaño de forma nativa como cualquier otra columna.

## Instalación

### 1. Instala Tampermonkey

Elige el navegador que utilices:

- [Google Chrome](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- [Microsoft Edge](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndphd)
- [Mozilla Firefox](https://addons.mozilla.org/firefox/addon/tampermonkey/)

### 2. Instala el script directamente

Pulsa este enlace con Tampermonkey instalado:

**[Instalar SAP C4C - Auto-refresh Plus](https://raw.githubusercontent.com/D-a-r-z/sap-c4c-autorefreshplus/main/sap-c4c-autorefreshplus.user.js)**

Tampermonkey debería abrir su pantalla de instalación automáticamente. Si el navegador solo muestra el código fuente, abre el enlace desde el icono de Tampermonkey o utiliza la instalación manual.

### Instalación manual

1. Abre el panel de Tampermonkey.
2. Crea un nuevo script.
3. Copia el contenido de [`sap-c4c-autorefreshplus.user.js`](./sap-c4c-autorefreshplus.user.js) y pégalo en el editor.
4. Guarda los cambios (`Ctrl + S`).
5. Recarga la pantalla de tickets en SAP C4C (`F5`).

El script incluye enlaces de actualización automática, por lo que Tampermonkey podrá detectar futuras versiones publicadas en GitHub.
