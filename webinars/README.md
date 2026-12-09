# 📅 Whazaa Webinars

Extensión de Chrome que manda los mensajes de tu webinar a tus **grupos de WhatsApp Web** en el día y la hora exactos, leyendo una **planilla de Google**.

- Los **audios salen como nota de voz grabada en el momento** ("grabando audio…" mientras dura, onda de voz, sin "reenviado"). Aceptan mp3, m4a, wav, ogg: se convierten solos.
- Videos, fotos y documentos con su texto como pie, textos y **encuestas**.
- Elegís **a qué grupos** va cada planilla desde WhatsApp Web, y podés **sumar grupos en cualquier momento**: les llega de ahí en adelante.
- Si la compu estaba apagada o WhatsApp Web cerrado, **no manda tarde por su cuenta**: aparece un aviso con **Enviar ahora** / **Descartar**.
- Avisa unos minutos antes y, si WhatsApp Web está cerrado, lo abre solo.

## Instalación (para probar)

1. Descomprimí el ZIP.
2. `chrome://extensions` → activá **Modo de desarrollador** → **Cargar descomprimida** → elegí la carpeta (la que tiene `manifest.json`).
3. Abrí WhatsApp Web. Abajo a la izquierda aparece el botón **📅 Webinars**.

## Uso (3 pasos)

1. Abrí tu planilla de Google en una pestaña de Chrome. ¿No tenés? Botón **📋 Crear planilla desde la plantilla**: hace una copia de la [plantilla con ejemplos](https://docs.google.com/spreadsheets/d/1OQdGu9ak-zGyAq4rABpRfpItlxEZsgcnEmhroSEdPfs/edit) (texto, video, audio, foto y encuesta).
2. En WhatsApp Web entrá al grupo.
3. Tocá **📅 Webinars** → aparecen la planilla y el grupo ya elegidos → **Programar mensajes**.

La primera vez el panel se abre solo. Para mandar la misma planilla a otro grupo, entrá a ese grupo y repetí: se suma al anterior.

Puede estar instalada junto con Whazaa: no se pisan.

## La planilla

Una fila = un mensaje que sale en WhatsApp. Las filas cuya columna **Mensaje** empieza con `EJEMPLO` no se mandan nunca (son las de la plantilla). Las filas con la **misma hora salen en orden**, de arriba hacia abajo, con unos segundos entre una y otra.

| Columna | Qué poner |
|---|---|
| **Fecha** | `16/12/2026` |
| **Hora** | `18:30` (24 h, hora de la compu) |
| **Tipo de envío** | `Envío de texto`, `Envío de video`, `Envío de foto`, `Envío de audio (nota de voz)`, `Envío de audio (archivo)`, `Envío de documento`, `Envío de encuesta` |
| **Contenido (texto / caption)** | El texto. En video/foto/documento es el pie. En encuesta: la pregunta y abajo `Opciones (una): A / B / C` (o `Opciones (varias): …`) |
| **Link (Drive)** | Link de Google Drive del archivo. Puede ser un link con texto, como “Abrir video” |
| Mensaje, Archivo, Duración, Transcripción… | Opcionales, para vos. Whazaa Webinars las ignora |
| **Para** *(opcional)* | Si una fila va solo a un grupo, su nombre exacto. Sin esta columna, todo va a los grupos elegidos |
| **Pausa (seg)** *(opcional)* | Espera antes de esa fila |
| **Si se atrasa** *(opcional)* | `Enviar igual` para que salga aunque llegue tarde |
| **¿Subido?** *(opcional)* | Si activás “Mandar solo las filas marcadas”, solo salen las que tengan la casilla marcada |

La planilla y los archivos de Drive se leen con tu cuenta de Google de ese Chrome. Si no, compartilos como “Cualquier persona con el enlace: lector”.

## Pedirle la planilla a Claude

> Armá la planilla de mensajes para el webinar del [fecha] con mi formato (Mensaje, Fecha, Hora, Tipo de envío, Contenido (texto / caption), Archivo, Link (Drive)).
> Una fila por cada mensaje que sale en WhatsApp. Si un texto va junto con un video, ponelo como pie del video, o en dos filas con la misma hora si quiero que salgan separados.
> Te adjunto los audios y videos: subilos a la carpeta "Campañas" de mi Drive y pegá el link de cada uno en su fila.
> Cronograma: [pegá acá el guion del lanzamiento].

## Cómo funciona por dentro

- El **fondo** de la extensión lee la planilla cada 2 minutos (como .xlsx, para no perder los links) y baja los archivos de Drive a la compu con anticipación.
- La pestaña de **WhatsApp Web** manda cada fila a su hora usando WA-JS (Apache 2.0), igual que el motor rápido de Whazaa.
- Todo queda en `chrome.storage` de esta compu. No hay servidores propios.

## Uso responsable

Pensada para mandar a **tus grupos**. No la uses para mandar mensajes masivos a personas: WhatsApp puede bloquear el número. No está afiliada a WhatsApp ni a Meta.
