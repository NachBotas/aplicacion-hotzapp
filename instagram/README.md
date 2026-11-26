# ⚡ Instazaa – Respuestas rápidas y seguimiento para Instagram DM

Extensión de Chrome para los mensajes directos de Instagram en la compu (instagram.com/direct).

## Qué hace

- **Respuestas rápidas**: texto (con variables como {primer_nombre} y {saludo}), **audios que llegan como mensaje de voz**, imágenes y secuencias con temporizadores.
- **Orden a tu gusto**: en el panel arrastrá la manija ⋮⋮ de cada respuesta (o usá ▲▼). La barra y el atajo `;` usan ese mismo orden.
- **Barra de respuestas** debajo de “Envía un mensaje…” y atajo **`;`** en la caja de mensaje.
- **Mensajes de voz**: el audio guardado se graba en el chat abierto como si lo grabaras vos. Tarda lo que dura el audio; mientras tanto aparece una píldora con cuenta regresiva y una ✕ para cancelar.
- **Etiquetas propias** (con nombre y color): botón **Etiquetas** arriba del chat, y en cada respuesta podés elegir qué etiqueta ponerle al chat después de enviarla.
- **Carteles en la lista de chats**: ⏳ amarillo para los que te escribieron y no respondiste, ↩ para los que no te contestan (seguimiento) y las etiquetas. Se pueden prender o apagar.
- **Pestaña Chats**: nuevas de hoy, esperando y seguimiento, con ✓ *conversación terminada* (vuelve si te escribe) y 🚫 *no es cliente* (no cuenta en nada).
- **Estadísticas**: nuevas, ya existían, totales, respondidas, tiempo de respuesta (hoy, 7 y 30 días).
- **Copia de seguridad en una carpeta** (Ajustes → Guardar backup): elegí la carpeta de Instazaa y adentro se crea `Instazaa-backup` con tus mensajes (`instazaa-datos.json`), los audios (`audios/`) y las imágenes (`imagenes/`) como archivos normales. Para recuperar todo: **Cargar backup** y elegís esa carpeta. Al actualizar Instazaa, no borres `Instazaa-backup`.
- **Diagnóstico** (en Ajustes).

## Instalación

1. Descomprimí el ZIP.
2. `chrome://extensions` → activá **Modo de desarrollador** → **Cargar descomprimida** → elegí la carpeta (la que tiene `manifest.json`).
3. Abrí instagram.com/direct y entrá a un chat.

## Cómo mide

Instazaa lee la lista de chats de Instagram mientras está abierta en la compu. Cuenta desde que se instaló: los horarios anteriores son aproximados (Instagram muestra “3 h”, “1 d”…), y “nuevas” son conversaciones que aparecieron después de instalarlo.

## Si algo no funciona

Instagram cambia su página seguido. Ajustes → **Copiar diagnóstico** y mandalo: no incluye mensajes, sólo cómo ve Instazaa la página.

## Uso responsable

Instazaa sólo envía lo que tocás, en el chat abierto. No la uses para spam: Instagram puede restringir cuentas. No está afiliada a Instagram ni a Meta.
