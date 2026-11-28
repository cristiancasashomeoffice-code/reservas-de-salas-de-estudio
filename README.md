# TP05 - Pipeline de middleware en Express

## Trabajo práctico 05

**Dominio:** reservas de salas de estudio. **Modalidad:** individual. **Puntaje:** 10 puntos.

Esta entrega corresponde al Trabajo práctico 05 de Desarrollo Back End con Node.js.
El foco no está en sumar funcionalidades, sino en demostrar el **orden, el alcance y el
comportamiento del middleware**: logging, identificador de solicitud, medición de
duración, layout, estáticos, parsers, router, validación y página 404.

Todo el código fuente —incluido el router— está en `src/index.js`, como exige el
enunciado.

## Descripción

Aplicación web que permite consultar salas de estudio y reservar temporalmente un
turno. Las reservas iniciales son propias del trabajo y se mantienen en memoria
durante la sesión del servidor.

### Estructura de archivos

```
tp-05-salas-middleware/
|-- public/
|   `-- css/
|       `-- estilos.css
|-- src/
|   `-- index.js
|-- views/
|   |-- layouts/
|   |   `-- main.ejs
|   |-- reservas/
|   |   |-- lista.ejs
|   |   |-- detalle.ejs
|   |   `-- nueva.ejs
|   |-- inicio.ejs
|   `-- no-encontrado.ejs
|-- .gitignore
|-- package.json
|-- package-lock.json
`-- README.md
```

### Dependencias

- **Express**: servidor HTTP, router, middleware incorporado (`static`, `urlencoded`, `json`).
- **EJS**: motor de plantillas.
- **express-ejs-layouts**: layout compartido `views/layouts/main.ejs`.
- **morgan**: logging de solicitudes con formato `dev`.

`package.json` usa CommonJS y declara los scripts `start` (`node src/index.js`) y
`check` (`node --check src/index.js`). `.gitignore` excluye `node_modules` y `.env`.

## Instalación

Requisito: Node.js 18 o superior.

```bash
cd tp-05-salas-middleware
npm install
```

`npm install` instala las dependencias a partir de `package.json` y respeta las
versiones fijadas en `package-lock.json`, que se incluye en el repositorio.

## Ejecución

```bash
npm start
```

El servidor queda disponible en `http://localhost:3000`. Se puede cambiar el
puerto con la variable de entorno `PORT`. Para verificar la sintaxis:

```bash
npm run check
```

## Rutas

| Método | Ruta | Descripción | Respuesta |
| --- | --- | --- | --- |
| GET | `/` | Inicio: propósito de la app y enlaces al listado y al formulario | 200 HTML |
| GET | `/estado` | Estado del servicio con cantidad de reservas e ID de solicitud | 200 JSON |
| GET | `/reservas` | Listado de reservas, con estado vacío y enlaces | 200 HTML |
| GET | `/reservas/nueva` | Formulario de alta (se declara **antes** que `/:id`) | 200 HTML |
| GET | `/reservas/:id` | Detalle de una reserva | 200 HTML / 404 HTML |
| POST | `/reservas` | Alta válida | 302 a `/reservas` |
| POST | `/reservas` | Alta inválida | 400 HTML con errores |

Ejemplo de `GET /estado`:

```json
{
  "servicio": "activo",
  "cantidad": 4,
  "cantidadReservas": 4,
  "solicitudId": "BIB-0001"
}
```

El router se monta con `app.use('/reservas', reservasRouter)` y sus rutas internas
son relativas: `/`, `/nueva` y `/:id`. Por eso no se duplica el prefijo.

## Pipeline de middleware

Orden global aplicado en `src/index.js`:

```
morgan("dev")
→ identificarSolicitud
→ medirDuracion
→ expressLayouts
→ express.static
→ express.urlencoded
→ express.json
→ rutas de aplicación (/, /estado)
→ reservasRouter (montado en /reservas)
→ middleware 404 final
```

### ¿Por qué este orden?

- **Morgan** va primero para registrar todas las solicitudes, incluidas las que
  terminan en 404. `express.static` se registró después, así que los recursos
  estáticos exitosos también quedan registrados; no hace falta invocar la
  excepción documentada en el enunciado.
- **identificarSolicitud** y **medirDuracion** van antes que las rutas para que
  todas ellas —incluido `/estado` y el 404— tengan `solicitudId` y medición.
- **expressLayouts** se configura antes de renderizar cualquier vista.
- **express.urlencoded** y **express.json** van antes de las rutas porque la
  validación lee `req.body`. Sin parser, `req.body` no tendría los campos del
  formulario.
- Las **rutas de aplicación** van antes del router; el router responde las rutas
  bajo `/reservas`.
- El **middleware 404** va al final: recién ahí se sabe que ninguna ruta respondió.

### Diagrama: POST válido

```
POST /reservas
→ morgan("dev")
→ identificarSolicitud
→ medirDuracion
→ expressLayouts
→ express.urlencoded
→ reservasRouter
→ prepararAreaReservas
→ validarReserva
→ crearReserva
→ 302 /reservas
→ finish (ID, estado, duración)
```

`express.json` también forma parte del pipeline global, pero este formulario
envía `application/x-www-form-urlencoded`, por lo que lo consume
`express.urlencoded`. Luego del 302, el navegador hace un `GET /reservas` nuevo
que muestra la tarjeta agregada.

### Diagrama: POST inválido

```
POST /reservas con datos inválidos
→ morgan("dev")
→ identificarSolicitud
→ medirDuracion
→ expressLayouts
→ express.urlencoded
→ reservasRouter
→ prepararAreaReservas
→ validarReserva   ← termina acá: 400, render de reservas/nueva con role="alert", sin next()
✗ crearReserva     ← no se ejecuta, no se crea ningún registro
→ finish (ID, estado 400, duración)
```

## Alcance de cada función

| Función / middleware | Tipo | Alcance | Qué hace y cómo continúa |
| --- | --- | --- | --- |
| `morgan("dev")` | de terceros | global | Registra método, URL, estado y duración. Llama a `next()`. |
| `identificarSolicitud` | personalizado | global | Genera `BIB-0001`, `BIB-0002`, … los guarda en `res.locals.solicitudId` (disponible en vistas y en `/estado`). Llama a `next()`. |
| `medirDuracion` | personalizado | global | Guarda el inicio con `hrtime.bigint()`, registra `res.on("finish", …)`, llama a `next()` y **recién en finish** calcula e imprime ID, método, `req.originalUrl`, `res.statusCode` y milisegundos. |
| `ejsLayouts` | de terceros | global | Aplica `views/layouts/main.ejs` a las respuestas HTML. |
| `express.static` | incorporado | global | Sirve `public/css/estilos.css`. |
| `express.urlencoded` / `express.json` | incorporados | global | Poblan `req.body` antes de la validación. |
| `prepararAreaReservas` | personalizado | router | Define `res.locals.seccion = "Reservas de salas"` para listado y formulario. `/estado` no depende de este valor. Llama a `next()`. |
| `validarReserva` | personalizado | ruta POST | Normaliza y valida; en error responde 400 sin `next()`, en éxito prepara `req.reservaValidada` y llama a `next()`. |
| `crearReserva` | personalizado | ruta POST | Agrega el objeto validado al array en memoria y redirige 302. No repite la validación. |
| middleware 404 | personalizado | global, al final | Responde 404 y renderiza `no-encontrado.ejs`. No llama a `next()` después de renderizar. |

**Diferencia entre tipos:** los middleware **incorporados** vienen con Express
(`static`, `urlencoded`, `json`); los de **terceros** se instalan por separado
(`morgan`, `express-ejs-layouts`); los **personalizados** son funciones propias
del proyecto (`identificarSolicitud`, `medirDuracion`, `prepararAreaReservas`,
`validarReserva`, `crearReserva` y el 404).

**`next()`** pasa el control al siguiente middleware de la cadena. Quien responde
(`validarReserva` en error, `crearReserva`, el 404) **no** lo llama: la cadena
termina ahí.

**Evento `finish`:** se emite cuando la respuesta ya fue enviada. Por eso la
duración se calcula en ese momento y no antes; el evento `close` no se usa porque
puede dispararse por una conexión abortada.

## Validación

`validarReserva` se encarga de normalizar y comprobar; `crearReserva` sólo persiste.

- Textos normalizados con `trim()`: `estudiante`, `email`, `sala`, `fecha`, `turno`.
- `personas` convertido con `Number` y validado como **entero entre 1 y 6**.
- Campos obligatorios: estudiante, email, sala, fecha, turno y personas.
- Salas permitidas: `Sala Norte`, `Sala Sur`, `Sala Multimedia`.
- Turnos permitidos: `Mañana`, `Tarde`, `Noche`.
- Email debe contener `@`.
- La validación HTML (`required`, `type="email"`, `min`, `max`) es una ayuda del
  navegador; **no reemplaza** la validación del servidor.

**Camino inválido:** estado 400, render de `reservas/nueva`, valores conservados,
mensaje con `role="alert"`, sin `next()` y sin alta.

**Camino válido:** `req.reservaValidada` + `next()`; `crearReserva` agrega en
memoria y redirige 302 a `/reservas`. El `GET` posterior muestra la nueva tarjeta.

## Pruebas manuales

| Caso | Acción | Resultado esperado |
| --- | --- | --- |
| Inicio | `GET /` | 200, texto explicativo y enlaces |
| Estado | `GET /estado` | 200 JSON con `servicio`, `cantidad` y `solicitudId` |
| Listado | `GET /reservas` | 200 con cuatro reservas iniciales y enlaces |
| Estado vacío | Plantilla `lista.ejs` con array vacío | Mensaje "No hay reservas todavía" y enlace al formulario |
| Formulario | `GET /reservas/nueva` | 200 con seis controles y sus `label` |
| Detalle válido | `GET /reservas/2` | 200 con todos los datos |
| Detalle inexistente | `GET /reservas/9999` | 404 HTML |
| Campos vacíos | `POST /reservas` sin datos | 400, sin alta |
| Sala no permitida | `POST /reservas` con sala "Sala Oeste" | 400, sin alta |
| Turno no permitido | `POST /reservas` con turno "Madrugada" | 400, sin alta |
| Email sin `@` | `POST /reservas` con email " Ana " | 400, sin alta |
| Personas 0 o 7 | `POST /reservas` con personas 0 o 7 | 400, sin alta |
| Alta válida | `POST /reservas` con datos correctos | 302 a `/reservas`; el `GET` posterior muestra la tarjeta nueva con 200 |
| URL inexistente | `GET /ruta-que-no-existe` | 404 por el middleware final |
| Reinicio | Detener y ejecutar `npm start` | Vuelven sólo las cuatro reservas iniciales |

En cada caso, Morgan registra la solicitud y `medirDuracion` imprime una línea con
el ID (`BIB-0001`, `BIB-0002`, …), el método, la URL original, el código de estado
(200, 302, 400 o 404) y los milisegundos transcurridos hasta `finish`.

Ejemplo de alta válida:

```bash
curl -i -X POST http://localhost:3000/reservas \
  -d "estudiante=Ana+Gomez&email=ana@mail.com&sala=Sala+Sur&fecha=2026-10-12&turno=Tarde&personas=3"
```

## Persistencia temporal

Las reservas viven en un array de `src/index.js`. No hay base de datos, archivos
de reservas, sesiones ni cookies. Los ids se asignan de forma creciente con
`proximoId`. Al detener el servidor y volver a iniciarlo, el array se reconstruye
sólo con las cuatro reservas iniciales: las altas realizadas durante la sesión
anterior se pierden. Este comportamiento es el exigido por el enunciado.
