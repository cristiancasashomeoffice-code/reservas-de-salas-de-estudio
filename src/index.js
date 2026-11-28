'use strict';

// TP05 - Pipeline de middleware en Express.
// El router y todos los middleware permanecen en este archivo: separarlos
// en otros módulos corresponde a una semana posterior (fuera de alcance).

const path = require('node:path');
const express = require('express');
const ejsLayouts = require('express-ejs-layouts');
const morgan = require('morgan');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const SALAS_PERMITIDAS = ['Sala Norte', 'Sala Sur', 'Sala Multimedia'];
const TURNOS_PERMITIDOS = ['Mañana', 'Tarde', 'Noche'];

// Datos iniciales propios. Viven sólo en memoria: al reiniciar se recuperan
// únicamente estos cuatro registros.
const reservas = [
  {
    id: 1,
    estudiante: 'Lucía Fernández',
    email: 'lucia.fernandez@mail.com',
    sala: 'Sala Norte',
    fecha: '2026-10-06',
    turno: 'Mañana',
    personas: 2,
  },
  {
    id: 2,
    estudiante: 'Martín Acosta',
    email: 'martin.acosta@mail.com',
    sala: 'Sala Multimedia',
    fecha: '2026-10-07',
    turno: 'Tarde',
    personas: 5,
  },
  {
    id: 3,
    estudiante: 'Camila Ríos',
    email: 'camila.rios@mail.com',
    sala: 'Sala Sur',
    fecha: '2026-10-08',
    turno: 'Noche',
    personas: 4,
  },
  {
    id: 4,
    estudiante: 'Diego Navarro',
    email: 'diego.navarro@mail.com',
    sala: 'Sala Norte',
    fecha: '2026-10-09',
    turno: 'Tarde',
    personas: 1,
  },
];

let proximoId = reservas.reduce((maximo, reserva) => Math.max(maximo, reserva.id), 0) + 1;
let contadorSolicitudes = 0;

// ---------------------------------------------------------------------------
// Middleware global personalizado
// ---------------------------------------------------------------------------

// Identificador consecutivo compartido con vistas y con GET /estado.
function identificarSolicitud(req, res, next) {
  contadorSolicitudes += 1;
  res.locals.solicitudId = `BIB-${String(contadorSolicitudes).padStart(4, '0')}`;
  res.locals.servicio = 'activo';
  next();
}

// El cálculo ocurre recién en el evento finish, nunca antes de responder.
function medirDuracion(req, res, next) {
  const inicio = process.hrtime.bigint();

  res.on('finish', () => {
    const milisegundos = Number(process.hrtime.bigint() - inicio) / 1e6;
    console.log(
      `[${res.locals.solicitudId}] ${req.method} ${req.originalUrl} ` +
        `-> ${res.statusCode} (${milisegundos.toFixed(2)} ms)`
    );
  });

  next();
}

// ---------------------------------------------------------------------------
// Pipeline global: dependencias en orden
// ---------------------------------------------------------------------------
app.use(morgan('dev'));
app.use(identificarSolicitud);
app.use(medirDuracion);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.set('layout', 'layouts/main');
app.use(ejsLayouts);

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// ---------------------------------------------------------------------------
// Rutas de aplicación (no dependen de res.locals.seccion)
// ---------------------------------------------------------------------------
app.get('/', (req, res) => {
  res.status(200).render('inicio', { titulo: 'Inicio' });
});

app.get('/estado', (req, res) => {
  res.status(200).json({
    servicio: 'activo',
    cantidad: reservas.length,
    cantidadReservas: reservas.length,
    solicitudId: res.locals.solicitudId,
  });
});

// ---------------------------------------------------------------------------
// Router de reservas y middleware de área
// ---------------------------------------------------------------------------
const reservasRouter = express.Router();

function prepararAreaReservas(req, res, next) {
  res.locals.seccion = 'Reservas de salas';
  next();
}

function valoresDelFormulario(body = {}) {
  return {
    estudiante: String(body.estudiante ?? '').trim(),
    email: String(body.email ?? '').trim(),
    sala: String(body.sala ?? '').trim(),
    fecha: String(body.fecha ?? '').trim(),
    turno: String(body.turno ?? '').trim(),
    personas: String(body.personas ?? '').trim(),
  };
}

// Primer middleware de ruta: valida y prepara req.reservaValidada.
function validarReserva(req, res, next) {
  const valores = valoresDelFormulario(req.body || {});
  const errores = [];

  if (!valores.estudiante) {
    errores.push('El nombre del estudiante es obligatorio.');
  }
  if (!valores.email) {
    errores.push('El email es obligatorio.');
  } else if (!valores.email.includes('@')) {
    errores.push('El email debe contener el carácter @.');
  }
  if (!SALAS_PERMITIDAS.includes(valores.sala)) {
    errores.push('Elegí una sala permitida: Sala Norte, Sala Sur o Sala Multimedia.');
  }
  if (!valores.fecha) {
    errores.push('La fecha es obligatoria.');
  }
  if (!TURNOS_PERMITIDOS.includes(valores.turno)) {
    errores.push('Elegí un turno permitido: Mañana, Tarde o Noche.');
  }

  const personas = Number(valores.personas);
  if (!Number.isInteger(personas) || personas < 1 || personas > 6) {
    errores.push('Personas debe ser un número entero entre 1 y 6.');
  }

  if (errores.length > 0) {
    // Camino inválido: termina acá, sin next() y sin crear ningún registro.
    return res.status(400).render('reservas/nueva', {
      titulo: 'Corregir la reserva',
      valores,
      errores,
    });
  }

  // Camino válido: la validación ya terminó; el handler sólo persiste y redirige.
  req.reservaValidada = {
    estudiante: valores.estudiante,
    email: valores.email,
    sala: valores.sala,
    fecha: valores.fecha,
    turno: valores.turno,
    personas,
  };
  next();
}

// Segundo middleware de ruta: alta en memoria y redirección 302.
function crearReserva(req, res) {
  const reserva = { id: proximoId, ...req.reservaValidada };
  proximoId += 1;
  reservas.push(reserva);
  res.redirect(302, '/reservas');
}

reservasRouter.use(prepararAreaReservas);

reservasRouter.get('/', (req, res) => {
  res.status(200).render('reservas/lista', {
    titulo: 'Listado de reservas',
    reservas,
  });
});

// IMPORTANTE: /nueva se declara antes que /:id para que "nueva"
// no sea interpretada como un id.
reservasRouter.get('/nueva', (req, res) => {
  res.status(200).render('reservas/nueva', {
    titulo: 'Nueva reserva',
    valores: valoresDelFormulario(),
    errores: [],
  });
});

reservasRouter.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  const reserva = reservas.find((item) => item.id === id);

  if (!reserva) {
    return res.status(404).render('no-encontrado', {
      titulo: 'Reserva no encontrada',
      detalle: `No existe una reserva con id ${req.params.id}.`,
    });
  }

  res.status(200).render('reservas/detalle', {
    titulo: `Reserva N° ${reserva.id}`,
    reserva,
  });
});

reservasRouter.post('/', validarReserva, crearReserva);

app.use('/reservas', reservasRouter);

// ---------------------------------------------------------------------------
// Página 404 final: después de todas las rutas y del router. No llama a next().
// ---------------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).render('no-encontrado', {
    titulo: 'Página no encontrada',
    detalle: `La ruta ${req.originalUrl} no existe en esta aplicación.`,
  });
});

app.listen(PORT, () => {
  console.log(`Servidor escuchando en http://localhost:${PORT}`);
});
