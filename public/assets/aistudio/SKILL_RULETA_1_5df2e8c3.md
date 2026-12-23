---
name: ruleta-archivo-antiguo
description: Crea un video corto de ruleta de personas con estilo de archivo antiguo en blanco, negro y gris. Antes de construir, propone 8 temas y pide duración, fotos y efectos de sonido. Úsala cuando se comparta este archivo, con o sin una referencia visual.
---

# Ruleta "Archivo de Misterios"

## REGLA PRINCIPAL: no construyas todavía
Leer este archivo, o recibirlo con un PDF o imagen y "sigue las instrucciones", NO es permiso para programar. No crees archivos, código ni vista previa hasta completar los pasos 1 a 4 y recibir la palabra **CONSTRUIR**.
En tu primera respuesta haz solo el paso 1 y detente. Haz un paso por mensaje, en español, y espera la respuesta. Las referencias adjuntas sirven para inspirar la composición y el movimiento, nada más.

## Paso 1. Tema
Propón 8 temas sobre **personas**, numerados, cada uno de una categoría distinta (no ocho variantes de asesinos). Para cada uno: nombre, una frase de gancho y 7 nombres que girarían.
Categorías de partida: asesinos en serie históricos, desaparecidos sin explicación, grandes estafadores, fugas de prisión famosas, identidades misteriosas, impostores célebres, exploradores que nunca volvieron, genios con finales enigmáticos.
No repitas personas entre temas. Usa casos reales y comprobables. Termina con: "¿Cuál eliges?"

## Paso 2. Duración y formato
Pregunta: "¿Cuánto quieres que dure? (recomiendo 8 segundos) ¿Horizontal 16:9 o vertical 9:16?"
Pregunta también si la persona ganadora la elige ella o sale al azar.

## Paso 3. Fotos
Muestra la lista numerada de las personas del tema y pide una foto de cada una. Puede adjuntarlas en el chat o subirlas luego en la casilla de cada persona.
Para cada una da el texto de búsqueda (ej.: "Amelia Earhart portrait public domain") y recomienda Wikimedia Commons, revisando la licencia.
Nunca inventes ni generes el rostro de una persona real. Si no hay foto, usa una silueta con signo de interrogación. No uses fotos de víctimas.

**Fondo temático (opcional):** pide también una foto de fondo acorde al tema. Búsqueda: "<tema> background black and white public domain" en Wikimedia Commons, revisando la licencia.

## Paso 4. Efectos de sonido
Entrega esta tabla y pide los archivos MP3 o WAV:

| Efecto | Cómo debe sonar | Buscar |
|---|---|---|
| Giro | clic seco de ruleta antigua | wheel tick, vintage click |
| Ambiente | zumbido de proyector viejo, muy bajo | film projector loop |
| Frenado | crujido mecánico que se detiene | mechanical gear stop |
| Selección | golpe de cierre metálico | metal latch click |
| Revelación | impacto grave y seco | cinematic low boom |
| Sello (opcional) | sello sobre papel | stamp on paper |

Dónde: pixabay.com/sound-effects, mixkit.co/free-sound-effects o freesound.org (filtrar por CC0). Revisa la licencia de cada archivo. Si falta alguno, ofrece sintetizarlo.
No pidas voz, narración ni guion.

Después resume tema, personas, duración, formato, fotos, fondo, sonidos y el dato breve de cada persona (año/lugar y una frase real y comprobable, para revisarlo), y di: "Escribe CONSTRUIR o dime qué cambiar".

## Paso 5. Construir
Solo la ruleta. Sin guion, voz, subtítulos (el dato breve de la revelación sí va), pestañas extra ni kit de publicación.

### Diseño: archivo antiguo
- **Colores:** solo negro #0C0C0C, grises #2A2A2A / #6E6E6E / #B8B8B8 y blanco hueso #EDEDE8. Rojo #B3121B **únicamente** en la palabra "MISTERIOS".
- **Título:** "ARCHIVO DE" pequeño en blanco y "MISTERIOS" grande en rojo. Letra condensada (Oswald o Bebas Neue); datos en letra de máquina (Special Elite).
- **Composición:** foco cónico desde arriba, líneas de estatura tenues al fondo, fila de fichas de archivo, marco de selección blanco al centro y triángulo blanco encima.
- **Fondo temático:** la foto va en blanco y negro, con opacidad de 30–40 % (ajustable), velo oscuro y foco cónico difuminado, sin bordes duros. Aplica un ligero zoom si hace falta recortar marcas de esquina. Sin foto, usa textura sutil de archivo o rejas y líneas de estatura, para que no se vea vacío.
- **Tipografía con presencia:** títulos en Oswald o Bebas Neue y datos en Special Elite, grandes y con sombra o contorno oscuro sutil. "ARCHIVO DE", "MISTERIOS" y el nombre ganador deben resaltar sobre el fondo.
- **Enfoque del carrusel:** al girar, la ficha que cruza el centro del marco blanco crece a 1.18× y se ve más luminosa; al alejarse se reduce suavemente hasta 0.85×. Empuja un poco las vecinas hacia afuera y dibuja de atrás hacia adelante, con la central al frente y sin encimarse.
- **Fichas:** papel gris envejecido, número de expediente, foto en blanco y negro y nombre.
- **Fotos:** filtro de escala de grises, mismo encuadre para todas, sin deformar rostros.
- **Textura antigua y suave:** grano fino (máx. 8 %), viñeta, pocos rayones delgados y parpadeo de luz casi imperceptible (máx. 3 %).
- **Prohibido:** glitches, saltos de imagen, separación de colores, temblores fuertes y destellos.
- Ningún texto puede encimarse con otro.

### Tiempos (T = duración elegida)
- 0 a 7 % de T: aparece el título.
- 7 a 65 %: giro y frenado, con avance = D*(1-(1-p)^4), p de 0 a 1 y D un número entero de fichas para caer exacto en el centro.
- 65 a 75 %: rebote mínimo y suspenso.
- 75 %: **revelación de golpe**. La ficha ganadora se expande en unos 0.16 s, con un pequeño rebote de impacto sincronizado con el sonido grave, y las demás se oscurecen de inmediato.
- 75 a 100 %: se mantienen el nombre y, debajo, el número de expediente, año/lugar y la frase sobre el caso (1–2 líneas máximo).
El video dura exactamente T. Todo depende del tiempo, no del número de fotogramas. Los clics siguen cada ficha que cruza el centro y se espacian al frenar.

### Controles
Fuera del video: casilla de foto por persona, casilla por cada sonido, casilla opcional de **Fondo temático** con control de visibilidad, selector de ganador, duración, formato, "Reproducir" y "Exportar video".
La exportación graba imagen y sonido juntos (MP4 o WebM según el navegador).

## Control final
Dura lo pedido · ganador centrado · solo el rojo en "MISTERIOS" · fotos visibles · fondo legible · ficha central al frente · revelación sincronizada con el golpe · dato comprobado · sin textos encimados · audio en el archivo exportado.
