const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const dotenv = require("dotenv");

dotenv.config();

const {
  obtenerUsuarios,
  obtenerEquiposRecuperacion,
  esEquipoRecuperacion,
  normalizarNombre,
  validarUsuario,
  leerExcel,
  leerVentaVsMesAnterior,
  leerPlantilla,
  leerProductividadAntiguedad,
  leerPromotoresProductividadBaja,
  leerCeroVentasPorCanal,
  leerCarteraPorDia,
  leerProyeccion,
  leerDetalleVentaMensual,
  leerDetalleEquipoDiario,
  leerComparativaRecuperacionMesAnterior,
  leerGestionOdc,
  leerRecuperacionYCortes,
  leerRecuperacionVsPresupuesto,
  leerVisitasPorTipoGestion,
  leerAnalisisSabanaRecuperacion,
  actualizarDatosDesdeSupabase,
  reemplazarExcelEnSupabase,
  descargarExcelDesdeSupabase,
} = require("./services/excelService");

const {
  registrarLoginSupervisor,
  obtenerLoginsDelDia,
} = require(
  "./services/loginTrackerService"
);

// ==================================================
// SESIÓN ÚNICA POR DISPOSITIVO
// ==================================================

const {

  crearSesionUnica,

  validarSesionUnica,

  renovarSesionUnica,

  cerrarSesionUnica,

  listarSesionesUnicas,

  cerrarSesionPorDireccion,

} = require(
  "./services/singleSessionService"
);


// ==================================================
// HISTORIAL DE CHECKLISTS DE FOCO ROJO
// ==================================================

const {

  iniciarChecklist,

  obtenerSesion,

  abortarSesionChecklist,

  obtenerEstadoSesionChecklist,

  listarSesionesPendientes,

  guardarChecklist,

  obtenerHistorial,

} = require(
  "./services/checklistHistoryService"
);


// ==================================================
// MINUTAS DE COMPROMISO
// ==================================================

const {

  normalizarTexto:
    normalizarTextoMinuta,

  crearMinuta,

  listarMinutas,

  firmarMinuta,

  resolverMinuta,

} = require(
  "./services/minutaService"
);

// ==================================================
// CONFIGURACIÓN
// ==================================================

const app = express();

const PORT =
  process.env.PORT || 3001;

const JWT_SECRET =
  process.env.JWT_SECRET;


// ==================================================
// VALIDAR CONFIGURACIÓN
// ==================================================

if (!JWT_SECRET) {

  console.error(
    "❌ ERROR: Falta JWT_SECRET en el archivo .env"
  );

  process.exit(1);

}


// ==================================================
// MIDDLEWARE
// ==================================================

app.use(
  cors({

    origin: [

      "http://localhost:5173",

      "http://localhost:3000",

      "https://mega-control-salamanca-frontend.onrender.com",

      process.env.FRONTEND_URL,

    ].filter(Boolean),

    methods: [
      "GET",
      "POST",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-File-Name",
    ],

  })
);


app.use(
  express.json({

    // Permite recibir la firma digital
    // del supervisor en formato imagen.

    limit:
      "1mb",

  })
);


// ==================================================
// FUNCIONES AUXILIARES
// ==================================================

function normalizarSupervisor(
  supervisor
) {

  return String(
    supervisor || ""
  )
    .trim()
    .toUpperCase();

}


// ==================================================
// NORMALIZAR CLAVE PARA CONTROL DE LOGIN
// ==================================================

function normalizarClaveLogin(
  supervisor
) {

  return String(
    supervisor || ""
  )
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(
      /[\u0300-\u036f]/g,
      ""
    )
    .replace(
      /\s+/g,
      " "
    );

}


// ==================================================
// NORMALIZAR ROL
// ==================================================

function normalizarRol(
  rol
) {

  return String(
    rol || ""
  )
    .trim()
    .toUpperCase();

}


// ==================================================
// ACCESO AL PANEL DE RECUPERACIÓN
// ==================================================

function puedeAccederRecuperacion(
  rol
) {

  const rolNormalizado =
    normalizarRol(
      rol
    );


  return (
    rolNormalizado === "RECUPERACION" ||
    rolNormalizado === "DIRECCIÓN"
  );

}


function resolverSupervisorRecuperacion(req, res) {
  if (req.rol === "RECUPERACION") return req.supervisor;

  const { activos } = obtenerEquiposRecuperacion();
  if (activos.size === 1) return activos.values().next().value;

  res.status(409).json({
    correcto: false,
    mensaje: "Configura un solo supervisor activo con el rol RECUPERACION en USERS.",
  });

  return null;
}


// ==================================================
// AUTENTICACIÓN
// ==================================================

async function autenticarToken(
  req,
  res,
  next
) {

  try {

    const encabezado =
      req.headers.authorization;


    if (
      !encabezado ||
      !encabezado.startsWith(
        "Bearer "
      )
    ) {

      return res.status(401).json({

        correcto: false,

        mensaje:
          "No autorizado",

      });

    }


    const token =
      encabezado.substring(7);


    const datos =
      jwt.verify(
        token,
        JWT_SECRET
      );


    const rol =
      normalizarRol(
        datos.rol
      );


   const tieneSupervisor =
  Boolean(
    normalizarSupervisor(
      datos.supervisor
    )
  );

const tieneSupervisorPromotor =
  Boolean(
    normalizarSupervisor(
      datos.supervisorPromotor
    )
  );

const tokenValido =
  rol === "DIRECCIÓN" ||
  rol === "RECUPERACION" ||
  (
    rol === "SUPERVISOR" &&
    tieneSupervisor
  ) ||
  (
    rol === "PROMOTOR" &&
    tieneSupervisorPromotor &&
    datos.empleado
  );


if (!tokenValido) {

  return res.status(401).json({

    correcto: false,

    mensaje:
      "Token inválido",

  });

}


        if (rol === "RECUPERACION") {
      const usuarioActivo = obtenerUsuarios().some((usuario) =>
        usuario.usuario.toLowerCase() === String(datos.usuario ?? "").trim().toLowerCase() &&
        normalizarNombre(usuario.estado) === "ACTIVO" &&
        normalizarRol(usuario.rol) === "RECUPERACION" &&
        normalizarNombre(usuario.supervisor) === normalizarNombre(datos.supervisor) &&
        tieneSupervisor
      );

      if (!usuarioActivo) {
        return res.status(401).json({
          correcto: false,
          mensaje: "Tu acceso de Recuperación cambió. Vuelve a iniciar sesión.",
        });
      }
    }


    // ================================================
// VALIDAR SESIÓN ÚNICA DEL SUPERVISOR
// ================================================

if (
  rol === "SUPERVISOR"
) {

  const sesionId =
    String(
      datos.sesionId ?? ""
    ).trim();

  const dispositivoId =
    String(
      datos.dispositivoId ?? ""
    ).trim();


  // Los tokens creados antes de implementar
  // la sesión única deben volver a iniciar sesión.

  if (
    !sesionId ||
    !dispositivoId
  ) {

    return res
      .status(
        401
      )
      .json({

        correcto:
          false,

        codigo:
          "SESION_UNICA_REQUERIDA",

        mensaje:
          "Por seguridad debes volver a iniciar sesión.",

      });

  }


  const validacionSesion =
    await validarSesionUnica({

      usuario:
        datos.usuario,

      sesionId,

      dispositivoId,

    });


  if (
    !validacionSesion.valida
  ) {

    return res
      .status(
        401
      )
      .json({

        correcto:
          false,

        codigo:
          validacionSesion.codigo,

        mensaje:
          validacionSesion.codigo ===
          "SESION_REEMPLAZADA"

            ? "Tu sesión fue cerrada porque este usuario inició en otro dispositivo."

            : "Tu sesión terminó por inactividad. Vuelve a iniciar sesión.",

      });

  }


  req.sesionId =
    sesionId;

  req.dispositivoId =
    dispositivoId;

}


    req.supervisor =
      normalizarSupervisor(
        datos.supervisor
      );

    req.supervisorPromotor =
  normalizarSupervisor(
    datos.supervisorPromotor
  );

req.empleado =
  String(
    datos.empleado ?? ""
  ).trim();


    req.usuario =
      datos.usuario || "";

    req.rol =
      rol;


    next();

  } catch (error) {

    return res.status(401).json({

      correcto: false,

      mensaje:
        "Sesión inválida o expirada",

    });

  }

}



// ==================================================
// AUTORIZACIÓN CENTRALIZADA POR ROL
// ==================================================

function autorizarRoles(
  ...rolesPermitidos
) {

  const roles =
    new Set(
      rolesPermitidos.map(
        normalizarRol
      )
    );


  return (
    req,
    res,
    next
  ) => {

    const rol =
      normalizarRol(
        req.rol
      );


    if (
      !roles.has(
        rol
      )
    ) {

      return res
        .status(403)
        .json({

          correcto: false,

          mensaje:
            "No tienes autorización para consultar esta información",

        });

    }


    next();

  };

}


// ==================================================
// IDENTIFICAR SUPERVISOR Y PROMOTOR DEL CHECKLIST
// ==================================================

async function obtenerIdentidadChecklist(
  req,
  res
) {

  const promotor =
    String(
      req.method === "GET"
        ? req.query.promotor
        : req.body?.promotor ?? ""
    ).trim();


  // El supervisor solamente puede consultar
  // información correspondiente a su propio equipo.
  //
  // Dirección sí puede seleccionar un supervisor.

  const supervisor =
    req.rol === "DIRECCIÓN"
      ? String(
          req.method === "GET"
            ? req.query.supervisor
            : req.body?.supervisor ?? ""
        ).trim()
      : req.supervisor;


  const rolPermitido =
    req.rol === "SUPERVISOR" ||
    req.rol === "DIRECCIÓN";


  if (
    !rolPermitido
  ) {

    res.status(
      403
    ).json({

      correcto:
        false,

      mensaje:
        "No tienes autorización para consultar checklists",

    });

    return null;

  }


  if (
    !promotor ||
    !supervisor ||
    promotor.length > 160 ||
    supervisor.length > 160
  ) {

    res.status(
      400
    ).json({

      correcto:
        false,

      mensaje:
        "Supervisor o promotor no válido",

    });

    return null;

  }


  const datos =
    await leerExcel();


  const promotorEncontrado =
    (
      datos.registros || []
    ).find(
      (registro) =>

        normalizarSupervisor(
          registro.supervisor
        ) ===
        normalizarSupervisor(
          supervisor
        ) &&

        normalizarSupervisor(
          registro.nombre
        ) ===
        normalizarSupervisor(
          promotor
        )
    );


  if (
    !promotorEncontrado
  ) {

    res.status(
      404
    ).json({

      correcto:
        false,

      mensaje:
        "El promotor no fue encontrado dentro del equipo indicado",

    });

    return null;

  }


  return {

    supervisor,

    promotor,

    promotorEncontrado,

  };

}


// ==================================================
// OCULTAR HORARIOS PARA EL SUPERVISOR
// ==================================================

function prepararChecklistParaSupervisor(
  registro
) {

  const {

  inicio,

  fin,

  fechaHora,

  sesionId,

  duracionSegundos,

  ...datosVisibles

} = registro;


  const fechaRegistro =
    fin ||
    fechaHora;


  const fecha =
    fechaRegistro
      ? new Intl.DateTimeFormat(
          "en-CA",
          {

            timeZone:
              "America/Mexico_City",

            year:
              "numeric",

            month:
              "2-digit",

            day:
              "2-digit",

          }
        ).format(
          new Date(
            fechaRegistro
          )
        )
      : "";


  // No se envían inicio, fin ni duración
  // cuando la petición pertenece al supervisor.

  return {

    ...datosVisibles,

    fecha,

  };

}



// ==================================================
// CONSULTAR SESIONES PENDIENTES — DIRECCIÓN
// ==================================================

app.get(
  "/api/checklists-foco-rojo/pendientes",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (
    req,
    res
  ) => {

    try {

      const sesiones =
        await listarSesionesPendientes();


      return res.json({

        correcto:
          true,

        total:
          sesiones.length,

        sesiones,

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al consultar sesiones pendientes de checklist:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudieron consultar los checks pendientes",

        });

    }

  }
);


// ==================================================
// ABORTAR SESIÓN PENDIENTE — DIRECCIÓN
// ==================================================

app.post(
  "/api/checklists-foco-rojo/abortar",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (
    req,
    res
  ) => {

    try {

      const {

        sesionId,

        motivo = "",

      } = req.body || {};


      if (
        typeof sesionId !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(
          sesionId
        )
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "La sesión seleccionada no es válida",

          });

      }


      if (
        typeof motivo !== "string" ||
        motivo.trim().length < 3 ||
        motivo.trim().length > 500
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "Escribe un motivo de entre 3 y 500 caracteres",

          });

      }


      // Volvemos a consultar las sesiones pendientes
      // para impedir abortar un check ya terminado.

      const pendientes =
        await listarSesionesPendientes();


      const sesionPendiente =
        pendientes.find(
          (sesion) =>
            sesion.id ===
            sesionId
        );


      if (
        !sesionPendiente
      ) {

        return res
          .status(
            404
          )
          .json({

            correcto:
              false,

            mensaje:
              "La sesión ya no está pendiente o ya fue terminada",

          });

      }


      const sesionAbortada =
        await abortarSesionChecklist({

          sesionId,

          abortadoPor:
            req.usuario,

          motivo:
            motivo.trim(),

        });


      if (
        !sesionAbortada
      ) {

        return res
          .status(
            404
          )
          .json({

            correcto:
              false,

            mensaje:
              "No se encontró la sesión activa",

          });

      }


      return res.json({

        correcto:
          true,

        mensaje:
          "Check pendiente abortado correctamente",

        sesion: {

          id:
            sesionAbortada.id,

          supervisor:
            sesionAbortada.supervisor,

          promotor:
            sesionAbortada.promotor,

          abortadaEn:
            sesionAbortada.abortadaEn,

        },

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al abortar sesión de checklist:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo abortar el check pendiente",

        });

    }

  }
);


// ==================================================
// CONSULTAR ESTADO DE SESIÓN DEL CHECKLIST
// ==================================================

app.get(
  "/api/checklists-foco-rojo/sesion/:sesionId/estado",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

      const identidad =
        await obtenerIdentidadChecklist(
          req,
          res
        );


      if (
        !identidad
      ) {

        return;

      }


      const estado =
        await obtenerEstadoSesionChecklist({

          sesionId:
            String(
              req.params.sesionId ?? ""
            ).trim(),

          supervisor:
            identidad.supervisor,

          promotor:
            identidad.promotor,

          usuario:
            req.usuario,

        });


      return res.json({

        correcto:
          true,

        ...estado,

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al consultar el estado de la sesión del checklist:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo consultar el estado del check pendiente",

        });

    }

  }
);


// ==================================================
// INICIAR CHECKLIST DE FOCO ROJO
// ==================================================

app.post(
  "/api/checklists-foco-rojo/iniciar",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

      const identidad =
        await obtenerIdentidadChecklist(
          req,
          res
        );


      if (
        !identidad
      ) {

        return;

      }


      // ============================================
// CANDADO CENTRAL ENTRE DISPOSITIVOS
// ============================================

const sesionesPendientes =
  await listarSesionesPendientes();


const usuarioActual =
  String(
    req.usuario ?? ""
  )
    .trim()
    .toUpperCase();


const sesionPendiente =
  sesionesPendientes.find(
    (sesion) =>
      String(
        sesion.usuario ?? ""
      )
        .trim()
        .toUpperCase() ===
      usuarioActual
  );


if (
  sesionPendiente
) {

  return res
    .status(
      409
    )
    .json({

      correcto:
        false,

      codigo:
        "CHECKLIST_PENDIENTE_OTRO_DISPOSITIVO",

      mensaje:
        sesionPendiente.expirada

          ? `Ya tienes un check expirado pendiente de liberar con ${sesionPendiente.promotor}. Solicita a Dirección que lo aborte.`

          : `Ya tienes un check abierto con ${sesionPendiente.promotor}. Debes terminarlo antes de iniciar otro.`,

      pendiente: {

        supervisor:
          sesionPendiente.supervisor,

        promotor:
          sesionPendiente.promotor,

        inicio:
          sesionPendiente.inicio,

        expirada:
          sesionPendiente.expirada,

      },

    });

}


// ============================================
// INICIAR NUEVA SESIÓN
// ============================================

const sesionId =
  await iniciarChecklist({

    supervisor:
      identidad.supervisor,

    promotor:
      identidad.promotor,

    usuario:
      req.usuario,

  });


      // Solamente se devuelve el identificador.
      // La hora de inicio permanece en el servidor.

      return res
        .status(
          201
        )
        .json({

          correcto:
            true,

          sesionId,

        });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al iniciar el checklist de foco rojo:"
      );

      console.error(
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo iniciar el registro del checklist",

        });

    }

  }
);


// ==================================================
// CONSULTAR HISTORIAL DE CHECKLISTS
// ==================================================

app.get(
  "/api/checklists-foco-rojo",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

      const identidad =
        await obtenerIdentidadChecklist(
          req,
          res
        );


      if (
        !identidad
      ) {

        return;

      }


      const historialCompleto =
        await obtenerHistorial({

          supervisor:
            identidad.supervisor,

          promotor:
            identidad.promotor,

        });


      // Dirección recibe los horarios completos.
      //
      // El supervisor recibe el historial sin
      // hora de inicio, término ni duración.

      const historial =
        req.rol === "DIRECCIÓN"
          ? historialCompleto
          : historialCompleto.map(
              prepararChecklistParaSupervisor
            );


      const primeraEvaluacion =
        historial[0] ||
        null;


      const ultimaEvaluacion =
        historial.length > 0
          ? historial[
              historial.length - 1
            ]
          : null;


      const productividadInicial =
        primeraEvaluacion
          ? Number(
              primeraEvaluacion.productividad ??
              0
            )
          : null;


      const productividadUltima =
        ultimaEvaluacion
          ? Number(
              ultimaEvaluacion.productividad ??
              0
            )
          : null;


      const diferenciaProductividad =
        productividadInicial !== null &&
        productividadUltima !== null
          ? Number(
              (
                productividadUltima -
                productividadInicial
              ).toFixed(
                2
              )
            )
          : null;


      return res.json({

        correcto:
          true,

        supervisor:
          identidad.supervisor,

        promotor:
          identidad.promotor,

        totalChecklists:
          historial.length,

        comparativa: {

          productividadInicial,

          productividadUltima,

          diferencia:
            diferenciaProductividad,

          resultado:
            diferenciaProductividad === null
              ? "SIN HISTORIAL"
              : diferenciaProductividad > 0
                ? "MEJORÓ"
                : diferenciaProductividad < 0
                  ? "DISMINUYÓ"
                  : "SIN CAMBIO",

        },

        historial,

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al consultar el historial de checklists:"
      );

      console.error(
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo consultar el historial de checklists",

        });

    }

  }
);



// ==================================================
// GUARDAR CHECKLIST TERMINADO
// ==================================================

app.post(
  "/api/checklists-foco-rojo",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

      const identidad =
        await obtenerIdentidadChecklist(
          req,
          res
        );


      if (
        !identidad
      ) {

        return;

      }


      const {

  sesionId,

  checks,

  otraTecnicaHielo = "",

  otraArea,

  accionCorrectiva,

  diagnostico,

} = req.body || {};


      // ============================================
      // VALIDAR LA SESIÓN QUE INICIÓ EL CHECKLIST
      // ============================================

      const sesion =
        await obtenerSesion({

          sesionId,

          supervisor:
            identidad.supervisor,

          promotor:
            identidad.promotor,

          usuario:
            req.usuario,

        });


      if (
        !sesion
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "La sesión del checklist no es válida. Vuelve a abrir el checklist.",

          });

      }


      // La sesión no puede permanecer abierta
      // durante más de 24 horas.

      const antiguedadSesion =
        Date.now() -
        Date.parse(
          sesion.inicio
        );


      const LIMITE_SESION =
        24 *
        60 *
        60 *
        1000;


      if (
        !Number.isFinite(
          antiguedadSesion
        ) ||
        antiguedadSesion > LIMITE_SESION
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "La sesión del checklist expiró. Vuelve a abrirlo para realizar el registro.",

          });

      }


      // ============================================
      // VALIDAR CONTENIDO DEL CHECKLIST
      // ============================================

      const checksValidos =
        checks &&
        typeof checks === "object" &&
        !Array.isArray(
          checks
        ) &&
        Object.keys(
          checks
        ).length <= 150 &&
        Object.values(
          checks
        ).every(
          (valor) =>
            typeof valor === "boolean"
        );


      const textosValidos =

  typeof otraTecnicaHielo ===
    "string" &&

  otraTecnicaHielo.length <=
    300 &&

  typeof otraArea ===
    "string" &&

  otraArea.length <=
    1000 &&

  typeof accionCorrectiva ===
    "string" &&

  accionCorrectiva.length <=
    3000;

      const diagnosticoValido =
        Array.isArray(
          diagnostico
        ) &&
        diagnostico.length <= 30 &&
        diagnostico.every(
          (item) =>

            item &&
            typeof item.area === "string" &&
            item.area.length <= 100 &&
            Number.isInteger(
              item.oportunidades
            ) &&
            item.oportunidades >= 0
        );


      if (
        !checksValidos ||
        !textosValidos ||
        !diagnosticoValido
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "El checklist está incompleto o contiene información inválida",

          });

      }


      // ============================================
      // PRODUCTIVIDAD TOMADA DESDE EL SERVIDOR
      // ============================================

      const productividad =
        Number(
          identidad.promotorEncontrado
            .productividad
        );


      if (
        !Number.isFinite(
          productividad
        )
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "No se encontró una productividad válida para el promotor",

          });

      }


      // ============================================
      // CALCULAR DURACIÓN
      // ============================================

      const fin =
        new Date();


      const duracionSegundos =
        Math.max(
          0,
          Math.round(
            (
              fin.getTime() -
              Date.parse(
                sesion.inicio
              )
            ) /
            1000
          )
        );


      // ============================================
      // GUARDAR REGISTRO
      // ============================================

      const registro =
        await guardarChecklist({

          sesionId,

          supervisor:
            identidad.supervisor,

          promotor:
            identidad.promotor,

          productividad,

          checks,

otraTecnicaHielo:
  otraTecnicaHielo.trim(),

otraArea:
  otraArea.trim(),

accionCorrectiva:
  accionCorrectiva.trim(),

          diagnostico:
            diagnostico.map(
              (
                {
                  area,
                  oportunidades,
                }
              ) => ({

                area,

                oportunidades,

              })
            ),

          registradoPor:
            req.usuario,

          inicio:
            sesion.inicio,

          duracionSegundos,

        });


      // Si lo guarda Dirección, recibe el registro
      // completo. Si lo guarda un supervisor,
      // recibe una respuesta sin horarios.

      const registroVisible =
        req.rol === "DIRECCIÓN"
          ? registro
          : prepararChecklistParaSupervisor(
              registro
            );


      return res
        .status(
          201
        )
        .json({

          correcto:
            true,

          mensaje:
            "Checklist registrado correctamente",

          registro:
            registroVisible,

        });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al guardar el checklist:"
      );

      console.error(
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo guardar el checklist",

        });

    }

  }
);


// ==================================================
// RUTA PRINCIPAL
// ==================================================

app.get(
  "/",
  (req, res) => {

    res.json({

      correcto: true,

      mensaje:
        "🚀 Backend SEGUIMIENTO 2.0 funcionando",

    });

  }
);


// ==================================================
// LOGIN
// ==================================================

app.post(
  "/auth/login",
  async (req, res) => {

    try {

      const {

  usuario,

  password,

  dispositivoId,

} = req.body || {};


      if (
        !usuario ||
        !password
      ) {

        return res.status(400).json({

          correcto: false,

          mensaje:
            "Usuario y contraseña son obligatorios",

        });

      }


      const resultado =
        validarUsuario(
          usuario,
          password
        );


      if (
        !resultado.correcto
      ) {

        return res.status(401).json(
          resultado
        );

      }


    await leerExcel();

const supervisor =
  normalizarSupervisor(
    resultado.supervisor
  );

const supervisorPromotor =
  normalizarSupervisor(
    resultado.supervisorPromotor
  );

const empleado =
  String(
    resultado.empleado ?? ""
  ).trim();


       const rol =
       normalizarRol(
        resultado.rol
  );




      // ==========================================
// VALIDAR SESIÓN ÚNICA DEL SUPERVISOR
// ==========================================

let sesionId =
  null;

let dispositivoSesion =
  "";


// El candado se aplica al rol SUPERVISOR.
// Dirección, Recuperación y Promotor conservan
// su funcionamiento actual.

if (
  rol === "SUPERVISOR"
) {

  const resultadoSesion =
    await crearSesionUnica({

      usuario,

      dispositivoId,

      rol,

      supervisor,

    });


  if (
    !resultadoSesion.permitida
  ) {

    const estadoHttp =
      resultadoSesion.codigo ===
      "SESION_ACTIVA_OTRO_DISPOSITIVO"
        ? 409
        : 400;


    return res
      .status(
        estadoHttp
      )
      .json({

        correcto:
          false,

        codigo:
          resultadoSesion.codigo,

        mensaje:
          resultadoSesion.mensaje,

        sesion:
          resultadoSesion.sesion ||
          null,

      });

  }


  sesionId =
    resultadoSesion.sesion.sesionId;

  dispositivoSesion =
    resultadoSesion.sesion.dispositivoId;

}



      


      const token =
  jwt.sign(

    {

      usuario:
        String(usuario)
          .trim()
          .toUpperCase(),

      supervisor,

      supervisorPromotor,

      empleado,

      rol:
  normalizarRol(
    resultado.rol
  ),

sesionId,

dispositivoId:
  dispositivoSesion,

    },

    JWT_SECRET,

    {

      expiresIn:
        "12h",

    }

  );


      // ==================================================
// MANTENER ACTIVA LA SESIÓN ÚNICA
// ==================================================

app.post(
  "/auth/heartbeat",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

      // Solamente los supervisores utilizan
      // el candado de sesión única.

      if (
        normalizarRol(
          req.rol
        ) !== "SUPERVISOR"
      ) {

        return res.json({

          correcto:
            true,

        });

      }


      const resultado =
        await renovarSesionUnica({

          usuario:
            req.usuario,

          sesionId:
            req.sesionId,

          dispositivoId:
            req.dispositivoId,

        });


      if (
        !resultado.valida
      ) {

        return res
          .status(
            401
          )
          .json({

            correcto:
              false,

            codigo:
              resultado.codigo,

            mensaje:
              "La sesión ya no está activa.",

          });

      }


      return res.json({

        correcto:
          true,

        ultimaActividad:
          resultado.sesion
            .ultimaActividad,

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al renovar la sesión única:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo renovar la sesión",

        });

    }

  }
);


// ==================================================
// CERRAR SESIÓN ÚNICA
// ==================================================

app.post(
  "/auth/logout",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

      if (
        normalizarRol(
          req.rol
        ) === "SUPERVISOR"
      ) {

        await cerrarSesionUnica({

          usuario:
            req.usuario,

          sesionId:
            req.sesionId,

          dispositivoId:
            req.dispositivoId,

        });

      }


      return res.json({

        correcto:
          true,

        mensaje:
          "Sesión cerrada correctamente",

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al cerrar la sesión única:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo cerrar la sesión en el servidor",

        });

    }

  }
);




      // ==================================================
// CONSULTAR SESIONES DE SUPERVISORES — DIRECCIÓN
// ==================================================

app.get(
  "/api/sesiones-activas",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (
    req,
    res
  ) => {

    try {

      const sesiones =
        await listarSesionesUnicas();


      return res.json({

        correcto:
          true,

        total:
          sesiones.length,

        sesiones,

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al consultar sesiones activas:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudieron consultar las sesiones activas",

        });

    }

  }
);


// ==================================================
// LIBERAR SESIÓN DE SUPERVISOR — DIRECCIÓN
// ==================================================

app.post(
  "/api/sesiones-activas/liberar",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (
    req,
    res
  ) => {

    try {

      const usuario =
        String(
          req.body?.usuario ?? ""
        )
          .trim()
          .toUpperCase();


      if (
        !usuario ||
        usuario.length > 150
      ) {

        return res
          .status(
            400
          )
          .json({

            correcto:
              false,

            mensaje:
              "El usuario seleccionado no es válido",

          });

      }


      const liberada =
        await cerrarSesionPorDireccion({

          usuario,

        });


      if (
        !liberada
      ) {

        return res
          .status(
            404
          )
          .json({

            correcto:
              false,

            mensaje:
              "La sesión ya no existe o ya fue liberada",

          });

      }


      return res.json({

        correcto:
          true,

        mensaje:
          `La sesión de ${usuario} fue liberada correctamente.`,

      });

    } catch (
      error
    ) {

      console.error(
        "❌ Error al liberar sesión desde Dirección:",
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo liberar la sesión seleccionada",

        });

    }

  }
);




      // ==========================================
// REGISTRAR ACCESO DEL SUPERVISOR
// ==========================================

try {

  await registrarLoginSupervisor({

    supervisor,

    rol,

  });

} catch (errorRegistro) {

  // Un problema con el registro no debe
  // impedir que el supervisor inicie sesión.

  console.error(
    "⚠️ No se pudo registrar el login:"
  );

  console.error(
    errorRegistro
  );

}


      return res.json({

        correcto: true,

        token,

        supervisor,

        empleado:
          resultado.empleado,

        rol,
      });

    } catch (error) {

      console.error(
        "❌ Error en /auth/login:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "Error interno del servidor",

      });

    }

  }
);


// ==================================================
// 👑 DIRECCIÓN — LOGIN DE SUPERVISORES HOY
// ==================================================

app.get(
  "/api/direccion/logins-hoy",
  autenticarToken,
  async (req, res) => {

    try {

      // ============================================
      // ACCESO EXCLUSIVO PARA DIRECCIÓN
      // ============================================

      if (
        normalizarRol(
          req.rol
        ) !== "DIRECCIÓN"
      ) {

        return res
          .status(403)
          .json({

            correcto: false,

            mensaje:
              "Acceso exclusivo para Dirección",

          });

      }


      // ============================================
      // USUARIOS ACTIVOS DEL EXCEL
      // ============================================

      const usuarios =
        obtenerUsuarios();


      // ============================================
      // ACCESOS REGISTRADOS HOY
      // ============================================

      const {
        fecha,
        accesos,
      } =
        await obtenerLoginsDelDia();


      const mapaSupervisores =
        new Map();


      // ============================================
      // SOLO SUPERVISORES ACTIVOS
      // ============================================

      for (
        const usuario
        of usuarios
      ) {

        const estado =
          String(
            usuario.estado || ""
          )
            .trim()
            .toUpperCase();


        const rol =
          normalizarRol(
            usuario.rol
          );


        const supervisor =
          String(
            usuario.supervisor || ""
          ).trim();


           const clave =
            normalizarClaveLogin(
            supervisor
            );


        if (
          estado !== "ACTIVO" ||
          rol !== "SUPERVISOR" ||
          !clave
        ) {

          continue;

        }


        const acceso =
          accesos[
            clave
          ] || null;


        mapaSupervisores.set(
          clave,
          {

            clave,

            supervisor,

            logueado:
              Boolean(
                acceso
              ),

            primerAcceso:
              acceso?.primerAcceso ||
              null,

            ultimoAcceso:
              acceso?.ultimoAcceso ||
              null,

            accesos:
              Number(
                acceso?.accesos || 0
              ),

          }
        );

      }


      const supervisores =
        Array.from(
          mapaSupervisores.values()
        );


      // ============================================
      // YA SE LOGUEARON
      // ============================================

      const logueados =
        supervisores
          .filter(
            (registro) =>
              registro.logueado
          )
          .sort(
            (
              registroA,
              registroB
            ) =>

              new Date(
                registroA.primerAcceso
              ) -

              new Date(
                registroB.primerAcceso
              )
          );


      // ============================================
      // PENDIENTES
      // ============================================

      const pendientes =
        supervisores
          .filter(
            (registro) =>
              !registro.logueado
          )
          .sort(
            (
              registroA,
              registroB
            ) =>

              registroA.supervisor
                .localeCompare(
                  registroB.supervisor,
                  "es"
                )
          );


      // ============================================
      // RESPUESTA
      // ============================================

      return res.json({

        correcto: true,

        fecha,

        total:
          supervisores.length,

        totalLogueados:
          logueados.length,

        totalPendientes:
          pendientes.length,

        logueados,

        pendientes,

      });


    } catch (error) {

      console.error(
        "❌ Error en /api/direccion/logins-hoy:"
      );

      console.error(
        error
      );


      return res
        .status(500)
        .json({

          correcto: false,

          mensaje:
            "No se pudo consultar el estado de los accesos",

        });

    }

  }
);


// ==================================================
// PENETRACIÓN POR COLONIA
// ==================================================

app.get(
  "/api/penetracion",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


      return res.json({

        correcto: true,

        registros:
          datos.penetracion || [],

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/penetracion:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar la información de penetración",

      });

    }

  }
);


// ==================================================
// AVANCE SEMANAL
// ==================================================

app.get(
  "/api/avance-semanal",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();

      const supervisor =
        req.supervisor;

      const registros =
        (datos.avanceSemanal || [])
          .filter(
            (item) =>
              normalizarSupervisor(
                item.supervisor
              ) === supervisor
          );


      return res.json({

        correcto: true,

        supervisor,

        registros,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/avance-semanal:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el avance semanal",

      });

    }

  }
);


// ==================================================
// RANKING DE SUPERVISORES
// ==================================================

app.get(
  "/api/ranking-supervisores",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


      const ranking =
        (datos.rankingSupervisores || [])

        

          .map(
            (item) => ({

              supervisor:
                item.supervisor,

              productividad:
                Number(
                  item.productividad || 0
                ),

              posicion:
                item.posicion,

              movil:
                Number(
                  item.movil || 0
                ),

              netflix:
                Number(
                  item.netflix || 0
                ),

              disney:
                Number(
                  item.disney || 0
                ),

              max:
                Number(
                  item.max || 0
                ),

            })
          );


      return res.json({

        correcto: true,

        ranking,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/ranking-supervisores:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el ranking de supervisores",

      });

    }

  }
);


// ==================================================
// REGISTROS DEL EQUIPO
// ==================================================

app.get(
  "/api/registros",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR",
    "RECUPERACION"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


      const rol =
        normalizarRol(
          req.rol
        );


            if (
        rol === "RECUPERACION" ||
        (rol === "DIRECCIÓN" && req.query.equipo === "recuperacion")
      ) {
        const supervisor = resolverSupervisorRecuperacion(req, res);
        if (!supervisor) return;

        const claveSupervisor = normalizarNombre(supervisor);

        return res.json({
          correcto: true,
          rol,
          supervisor,
          registros: datos.registros.filter((registro) =>
            normalizarNombre(registro.supervisor) === claveSupervisor
          ),
        });
      }


      // Dirección recibe todos los registros.
      if (
        rol === "DIRECCIÓN"
      ) {

        const registros =
          datos.registros || [];


        console.log(
          "👔 DIRECCIÓN - REGISTROS TOTALES:",
          registros.length
        );


        return res.json({

          correcto: true,

          rol,

          registros,

        });

      }


      // Supervisor y Recuperación únicamente
      // consultan el equipo asociado a su token.

      const supervisor =
        req.supervisor;


      if (
        !supervisor
      ) {

        return res.status(403).json({

          correcto: false,

          mensaje:
            "No tienes un equipo asociado para consultar",

        });

      }


      const registros =
        (datos.registros || [])
          .filter(
            (registro) =>
              normalizarSupervisor(
                registro.supervisor
              ) === supervisor
          );


      console.log(
        "👤 USUARIO:",
        rol
      );

      console.log(
        "👨‍💼 SUPERVISOR:",
        supervisor
      );

      console.log(
        "👥 REGISTROS DE SU EQUIPO:",
        registros.length
      );


      return res.json({

        correcto: true,

        rol,

        supervisor,

        registros,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/registros:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudieron cargar los registros",

      });

    }

  }
);


// ==================================================
// CATÁLOGO DE FOCOS ROJOS PARA MINUTAS
// ==================================================

app.get(
  "/api/minutas/catalogo",

  autenticarToken,

  async (
    req,
    res
  ) => {

    try {

      // ============================================
      // ACCESO EXCLUSIVO DE DIRECCIÓN
      // ============================================

      if (
        req.rol !==
        "DIRECCIÓN"
      ) {

        return res
          .status(403)
          .json({

            correcto:
              false,

            mensaje:
              "Acceso exclusivo de Dirección",

          });

      }


      // ============================================
      // LEER INFORMACIÓN ACTUAL DEL EXCEL
      // ============================================

      const datos =
        await leerExcel();


      // ============================================
      // OBTENER ÚNICAMENTE FOCOS ROJOS
      // ============================================

      const focosRojos =
        (
          datos.registros ||
          []
        )
          .filter(
            (
              registro
            ) => {

              const diasSinVenta =
                Number(
                  registro.diasSinVenta
                ) || 0;


              const productividad =
                Number(
                  registro.productividad
                ) || 0;


              const recuperaciones =
                Number(
                  registro.recuperaciones
                ) || 0;


              return (

                diasSinVenta >= 3 ||

                productividad < 0.8 ||

                recuperaciones === 0

              );

            }
          )

          // ========================================
          // EXCLUIR VACANTES Y NOMBRES VACÍOS
          // ========================================

          .filter(
            (
              registro
            ) => {

              const nombre =
                normalizarTextoMinuta(
                  registro.nombre
                );


              return (

                nombre !== "" &&

                nombre !== "0" &&

                !nombre.includes(
                  "VACANTE"
                )

              );

            }
          )

          // ========================================
          // AGREGAR APPS, RX Y MÓVIL
          // ========================================

          .map(
            (
              registro
            ) => {

              const avance =
                (
                  datos.avanceSemanal ||
                  []
                ).find(
                  (
                    item
                  ) =>

                    normalizarTextoMinuta(
                      item.supervisor
                    ) ===
                    normalizarTextoMinuta(
                      registro.supervisor
                    ) &&

                    normalizarTextoMinuta(
                      item.nombre
                    ) ===
                    normalizarTextoMinuta(
                      registro.nombre
                    )
                );


              const apps =

                Number(
                  avance?.netflix ||
                  0
                ) +

                Number(
                  avance?.disney ||
                  0
                ) +

                Number(
                  avance?.max ||
                  0
                );


              return {

                supervisor:
                  registro.supervisor,

                promotor:
                  registro.nombre,

                productividad:
                  Number(
                    registro.productividad
                  ) || 0,

                diasSinVenta:
                  Number(
                    registro.diasSinVenta
                  ) || 0,

                apps,

                rx:
                  Number(
                    registro.recuperaciones
                  ) || 0,

                movil:
                  Number(
                    avance?.movil
                  ) || 0,

              };

            }
          )

          // ========================================
          // ORDENAR SUPERVISOR Y PROMOTOR
          // ========================================

          .sort(
            (
              registroA,
              registroB
            ) =>

              String(
                registroA.supervisor
              ).localeCompare(
                String(
                  registroB.supervisor
                )
              ) ||

              String(
                registroA.promotor
              ).localeCompare(
                String(
                  registroB.promotor
                )
              )
          );


      return res.json({

        correcto:
          true,

        focosRojos,

      });


    } catch (
      error
    ) {

      console.error(
        "❌ Error al cargar el catálogo de minutas:"
      );

      console.error(
        error
      );


      return res
        .status(500)
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo cargar el catálogo de focos rojos",

        });

    }

  }
);

// ==================================================
// CONSULTAR MINUTAS
// ==================================================

app.get(
  "/api/minutas",

  autenticarToken,

  async (
    req,
    res
  ) => {

    try {

      // ============================================
      // VALIDAR ROL
      // ============================================

      const rolPermitido =

        req.rol ===
          "DIRECCIÓN" ||

        req.rol ===
          "SUPERVISOR";


      if (
        !rolPermitido
      ) {

        return res
          .status(403)
          .json({

            correcto:
              false,

            mensaje:
              "No tienes autorización para consultar minutas",

          });

      }


      // ============================================
      // CARGAR TODAS LAS MINUTAS
      // ============================================

      const minutas =
        await listarMinutas();


      // ============================================
      // FILTRAR SEGÚN EL USUARIO
      // ============================================

      const minutasVisibles =

        req.rol ===
        "DIRECCIÓN"

          // Dirección puede verlas todas.

          ? minutas

          // Cada supervisor solamente puede
          // ver las minutas de su propio equipo.

          : minutas.filter(
              (
                minuta
              ) =>

                normalizarTextoMinuta(
                  minuta.supervisor
                ) ===

                normalizarTextoMinuta(
                  req.supervisor
                )
            );


      return res.json({

        correcto:
          true,

        minutas:
          minutasVisibles,

      });


    } catch (
      error
    ) {

      console.error(
        "❌ Error al consultar minutas:"
      );

      console.error(
        error
      );


      return res
        .status(500)
        .json({

          correcto:
            false,

          mensaje:
            "No se pudieron consultar las minutas",

        });

    }

  }
);

// ==================================================
// CREAR Y ENVIAR MINUTA AL SUPERVISOR
// ==================================================

app.post(
  "/api/minutas",

  autenticarToken,

  async (
    req,
    res
  ) => {

    try {

      // ============================================
      // ACCESO EXCLUSIVO DE DIRECCIÓN
      // ============================================

      if (
        req.rol !==
        "DIRECCIÓN"
      ) {

        return res
          .status(403)
          .json({

            correcto:
              false,

            mensaje:
              "Acceso exclusivo de Dirección",

          });

      }


      // ============================================
      // DATOS RECIBIDOS
      // ============================================

      const supervisor =
        String(
          req.body?.supervisor ??
          ""
        ).trim();


      const promotor =
        String(
          req.body?.promotor ??
          ""
        ).trim();


      const compromiso =
        String(
          req.body?.compromiso ??
          ""
        ).trim();


      // ============================================
      // VALIDAR INFORMACIÓN
      // ============================================

      if (
        !supervisor ||
        !promotor ||
        compromiso.length < 5 ||
        compromiso.length > 1000
      ) {

        return res
          .status(400)
          .json({

            correcto:
              false,

            mensaje:
              "Selecciona supervisor y foco rojo, y captura un compromiso válido",

          });

      }


      // ============================================
      // LEER DATOS ACTUALES
      // ============================================

      const datos =
        await leerExcel();


      // ============================================
      // VALIDAR SUPERVISOR Y PROMOTOR
      // ============================================

      const registro =
        (
          datos.registros ||
          []
        ).find(
          (
            item
          ) =>

            normalizarTextoMinuta(
              item.supervisor
            ) ===
            normalizarTextoMinuta(
              supervisor
            ) &&

            normalizarTextoMinuta(
              item.nombre
            ) ===
            normalizarTextoMinuta(
              promotor
            )
        );


      if (
        !registro
      ) {

        return res
          .status(404)
          .json({

            correcto:
              false,

            mensaje:
              "El promotor no pertenece al supervisor seleccionado",

          });

      }


      // ============================================
      // CONFIRMAR QUE SIGUE SIENDO FOCO ROJO
      // ============================================

      const esFocoRojo =

        Number(
          registro.diasSinVenta
        ) >= 3 ||

        Number(
          registro.productividad
        ) < 0.8 ||

        Number(
          registro.recuperaciones
        ) === 0;


      if (
        !esFocoRojo
      ) {

        return res
          .status(409)
          .json({

            correcto:
              false,

            mensaje:
              "El promotor ya no aparece como foco rojo en los datos actuales",

          });

      }


      // ============================================
      // BUSCAR APPS Y MÓVIL DEL PROMOTOR
      // ============================================

      const avance =
        (
          datos.avanceSemanal ||
          []
        ).find(
          (
            item
          ) =>

            normalizarTextoMinuta(
              item.supervisor
            ) ===
            normalizarTextoMinuta(
              supervisor
            ) &&

            normalizarTextoMinuta(
              item.nombre
            ) ===
            normalizarTextoMinuta(
              promotor
            )
        );


      const apps =

        Number(
          avance?.netflix ||
          0
        ) +

        Number(
          avance?.disney ||
          0
        ) +

        Number(
          avance?.max ||
          0
        );


      // ============================================
      // GUARDAR MINUTA
      // ============================================

      const minuta =
        await crearMinuta({

          supervisor,

          promotor,

          compromiso,

          creadaPor:
            req.usuario,

          metricas: {

            productividad:
              registro.productividad,

            diasSinVenta:
              registro.diasSinVenta,

            apps,

            rx:
              registro.recuperaciones,

            movil:
              avance?.movil ||
              0,

          },

        });


      return res
        .status(201)
        .json({

          correcto:
            true,

          mensaje:
            "Minuta enviada al dashboard del supervisor",

          minuta,

        });


    } catch (
      error
    ) {

      console.error(
        "❌ Error al crear la minuta:"
      );

      console.error(
        error
      );


      return res
        .status(500)
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo crear ni enviar la minuta",

        });

    }

  }
);


// ==================================================
// FIRMAR Y DEVOLVER MINUTA A DIRECCIÓN
// ==================================================

app.post(
  "/api/minutas/:id/firmar",

  autenticarToken,

  async (
    req,
    res
  ) => {

    try {

      // ============================================
      // SOLAMENTE PUEDE FIRMAR UN SUPERVISOR
      // ============================================

      if (
        req.rol !==
        "SUPERVISOR"
      ) {

        return res
          .status(403)
          .json({

            correcto:
              false,

            mensaje:
              "La firma corresponde al supervisor asignado",

          });

      }


      // ============================================
      // VALIDAR FIRMA
      // ============================================

      const firma =
        String(
          req.body?.firma ??
          ""
        );


      if (
        !firma.startsWith(
          "data:image/png;base64,"
        ) ||
        firma.length > 450000
      ) {

        return res
          .status(400)
          .json({

            correcto:
              false,

            mensaje:
              "La firma no es válida",

          });

      }


      // ============================================
      // BUSCAR LA MINUTA
      // ============================================

      const minutas =
        await listarMinutas();


      const minutaActual =
        minutas.find(
          (
            minuta
          ) =>
            minuta.id ===
            req.params.id
        );


      if (
        !minutaActual
      ) {

        return res
          .status(404)
          .json({

            correcto:
              false,

            mensaje:
              "Minuta no encontrada",

          });

      }


      // ============================================
      // VALIDAR QUE LE PERTENEZCA AL SUPERVISOR
      // ============================================

      if (
        normalizarTextoMinuta(
          minutaActual.supervisor
        ) !==
        normalizarTextoMinuta(
          req.supervisor
        )
      ) {

        return res
          .status(403)
          .json({

            correcto:
              false,

            mensaje:
              "Esta minuta pertenece a otro supervisor",

          });

      }


      // ============================================
      // GUARDAR FIRMA
      // ============================================

      const minuta =
        await firmarMinuta({

          id:
            req.params.id,

          firmaSupervisor:
            firma,

        });


      return res.json({

        correcto:
          true,

        mensaje:
          "Minuta firmada y devuelta a Dirección",

        minuta,

      });


    } catch (
      error
    ) {

      console.error(
        "❌ Error al firmar la minuta:"
      );

      console.error(
        error
      );


      const conflicto =
        /ya fue firmada|resuelta/i.test(
          error.message
        );


      return res
        .status(
          conflicto
            ? 409
            : 500
        )
        .json({

          correcto:
            false,

          mensaje:
            conflicto
              ? error.message
              : "No se pudo guardar la firma",

        });

    }

  }
);


// ==================================================
// RESOLVER COMPROMISO DE LA MINUTA
// ==================================================

app.post(
  "/api/minutas/:id/resolver",

  autenticarToken,

  async (
    req,
    res
  ) => {

    try {

      // ============================================
      // ACCESO EXCLUSIVO DE DIRECCIÓN
      // ============================================

      if (
        req.rol !==
        "DIRECCIÓN"
      ) {

        return res
          .status(403)
          .json({

            correcto:
              false,

            mensaje:
              "Acceso exclusivo de Dirección",

          });

      }


      // ============================================
      // RESULTADO RECIBIDO
      // ============================================

      const resultado =
        String(
          req.body?.resultado ??
          ""
        )
          .trim()
          .toUpperCase();


      // ============================================
      // VALIDAR RESULTADO
      // ============================================

      if (
        ![
          "CUMPLIDO",
          "NO_CUMPLIDO",
        ].includes(
          resultado
        )
      ) {

        return res
          .status(400)
          .json({

            correcto:
              false,

            mensaje:
              "Resultado de la minuta no válido",

          });

      }


      // ============================================
      // GUARDAR RESULTADO
      // ============================================

      const minuta =
        await resolverMinuta({

          id:
            req.params.id,

          resultado,

          usuario:
            req.usuario,

        });


      if (
        !minuta
      ) {

        return res
          .status(404)
          .json({

            correcto:
              false,

            mensaje:
              "Minuta no encontrada",

          });

      }


      return res.json({

        correcto:
          true,

        mensaje:
          resultado ===
          "CUMPLIDO"

            ? "Compromiso marcado como cumplido"

            : "Compromiso marcado como no cumplido",

        minuta,

      });


    } catch (
      error
    ) {

      console.error(
        "❌ Error al resolver la minuta:"
      );

      console.error(
        error
      );


      const conflicto =
        /debe firmar|ya fue resuelta/i.test(
          error.message
        );


      return res
        .status(
          conflicto
            ? 409
            : 500
        )
        .json({

          correcto:
            false,

          mensaje:
            conflicto
              ? error.message
              : "No se pudo actualizar la minuta",

        });

    }

  }
);

// ==================================================
// RECUPERACIONES VS MISMO DÍA DEL MES ANTERIOR
// ==================================================

app.get(
  "/api/recuperaciones-vs-mes-anterior",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const rol =
        normalizarRol(
          req.rol
        );


      // ============================================
      // PREPARAR EL RESUMEN DE UN SUPERVISOR
      // ============================================

      const crearResumen =
        (
          supervisor,
          comparativa
        ) => ({

          supervisor,

          clave:
            normalizarSupervisor(
              supervisor
            ),

          actual:
            Number(
              comparativa.totalActual ||
              0
            ),

          anterior:
            Number(
              comparativa.totalAnteriorMismoDia ||
              0
            ),

          diferencia:
            Number(
              comparativa.diferencia ||
              0
            ),

          variacionPorcentaje:
            comparativa.variacionPorcentaje,

        });


      // ============================================
      // DIRECCIÓN — TODOS LOS SUPERVISORES
      // ============================================

      if (
        rol === "DIRECCIÓN"
      ) {

        const datosExcel =
          await leerExcel();

        const mapaSupervisores =
          new Map();


        for (
          const registro of
          datosExcel.registros || []
        ) {

          const supervisor =
            String(
              registro.supervisor ?? ""
            ).trim();

          const clave =
            normalizarSupervisor(
              supervisor
            );


          if (
            !clave ||
            clave === "0" ||
            clave === "SUPERVISOR" ||
            clave === "TOTAL"
          ) {

            continue;

          }


          mapaSupervisores.set(
            clave,
            supervisor
          );

        }


        const supervisores = [];

        let referencia =
          null;


        for (
          const supervisor of
          mapaSupervisores.values()
        ) {

          const comparativa =
            leerComparativaRecuperacionMesAnterior(
              supervisor
            );


          referencia =
            referencia ||
            comparativa;


          supervisores.push(
            crearResumen(
              supervisor,
              comparativa
            )
          );

        }


        // ==========================================
        // MAYOR DÉFICIT PRIMERO
        // ==========================================

        supervisores.sort(
          (
            registroA,
            registroB
          ) => {

            if (
              registroA.diferencia !==
              registroB.diferencia
            ) {

              return (
                registroA.diferencia -
                registroB.diferencia
              );

            }


            return (
              registroB.actual -
              registroA.actual
            );

          }
        );


        return res.json({

          correcto: true,

          fechaCorte:
            referencia?.fechaCorte ||
            null,

          mesActual:
            referencia?.mesActual ||
            null,

          mesAnterior:
            referencia?.mesAnterior ||
            null,

          supervisores,

        });

      }


      // ============================================
      // SUPERVISOR — ÚNICAMENTE SU RESULTADO
      // ============================================

      const comparativa =
        leerComparativaRecuperacionMesAnterior(
          req.supervisor
        );


      const resumen =
        crearResumen(
          req.supervisor,
          comparativa
        );


     return res.json({

  correcto: true,

  fechaCorte:
    comparativa.fechaCorte,

  mesActual:
    comparativa.mesActual,

  mesAnterior:
    comparativa.mesAnterior,

  resumen,

  integrantes:
    comparativa.comparativaIntegrantes ||
    [],

});

    } catch (error) {

      console.error(
        "❌ Error en Recuperaciones vs Mes Anterior:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar Recuperaciones vs Mes Anterior",

      });

    }

  }
);

// ==================================================
// GESTIÓN DE ÓRDENES DE COBRANZA
// ==================================================

app.get(
  "/api/recuperacion/gestion-odc",
  autenticarToken,
  async (req, res) => {

    if (
      !puedeAccederRecuperacion(
        req.rol
      )
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo del equipo de Recuperación",

      });

    }


    try {

      const gestion =
        leerGestionOdc();


      return res.json({

        correcto: true,

        ...gestion,

      });

    } catch (error) {

      console.error(
        "❌ Error en Gestión de ODC:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar la Gestión de ODC",

      });

    }

  }
);


// ==================================================
// RECUPERACIÓN CON/SIN ESFUERZO Y CORTES
// ==================================================

app.get(
  "/api/recuperacion/recuperacion-cortes",
  autenticarToken,
  async (req, res) => {

    if (
      !puedeAccederRecuperacion(
        req.rol
      )
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo del equipo de Recuperación",

      });

    }


    try {

      const panorama =
        leerRecuperacionYCortes();


      return res.json({

        correcto: true,

        ...panorama,

      });

    } catch (error) {

      console.error(
        "❌ Error en Recuperación y Cortes:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar Recuperación y Cortes",

      });

    }

  }
);


// ==================================================
// RECUPERACIÓN VS PRESUPUESTO
// ==================================================

app.get(
  "/api/recuperacion/presupuesto",
  autenticarToken,
  async (req, res) => {

    if (
      !puedeAccederRecuperacion(
        req.rol
      )
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo del equipo de Recuperación",

      });

    }


    try {

      const presupuesto =
        leerRecuperacionVsPresupuesto();


      return res.json({

        correcto: true,

        ...presupuesto,

      });

    } catch (error) {

      console.error(
        "❌ Error en Recuperación vs Presupuesto:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar Recuperación vs Presupuesto",

      });

    }

  }
);


// ==================================================
// VISITAS POR TIPO DE GESTIÓN
// ==================================================

app.get(
  "/api/recuperacion/gestion-por-motivo",
  autenticarToken,
  async (req, res) => {

    if (
      !puedeAccederRecuperacion(
        req.rol
      )
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo del equipo de Recuperación",

      });

    }


    try {

      const gestion =
        leerVisitasPorTipoGestion();


      return res.json({

        correcto: true,

        ...gestion,

      });

    } catch (error) {

      console.error(
        "❌ Error en Visitas por Tipo de Gestión:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar la gestión por motivo",

      });

    }

  }
);


// ==================================================
// ANÁLISIS DE SÁBANA DE RECUPERACIÓN
// ==================================================

app.get(
  "/api/recuperacion/analisis-sabana",
  autenticarToken,
  async (req, res) => {

    if (
      !puedeAccederRecuperacion(
        req.rol
      )
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo del equipo de Recuperación",

      });

    }


    try {

      const analisis =
        leerAnalisisSabanaRecuperacion();


      return res.json({

        correcto: true,

        ...analisis,

      });

    } catch (error) {

      console.error(
        "❌ Error en Análisis de Sábana de Recuperación:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el análisis de la Sábana de Recuperación",

      });

    }

  }
);


// ==================================================
// RECUPERACIÓN VS MISMO DÍA DEL MES ANTERIOR
// ==================================================

app.get(
  "/api/recuperacion/comparativa-mes-anterior",
  autenticarToken,
  async (req, res) => {

    if (
      !puedeAccederRecuperacion(
        req.rol
      )
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo del equipo de Recuperación",

      });

    }


    try {

      const supervisorRecuperacion = resolverSupervisorRecuperacion(req, res);
      if (!supervisorRecuperacion) return;


            const comparativa =
        leerComparativaRecuperacionMesAnterior(
          supervisorRecuperacion,
          true
        );


      return res.json({

        correcto: true,

        ...comparativa,

      });

    } catch (error) {

      console.error(
        "❌ Error en comparativa de Recuperación:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar la comparativa de Recuperación",

      });

    }

  }
);


// ==================================================
// TOP 3 CL SALAMANCA
// ==================================================

app.get(
  "/api/top3-cl",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


      const ranking =
        (datos.registros || [])
                  .filter((registro) => !registro.equipoRecuperacion)
                  

          .sort(
            (a, b) =>
              Number(
                b.productividad || 0
              ) -
              Number(
                a.productividad || 0
              )
          )

          .slice(0, 3)

          .map(
            (registro, index) => ({

              posicion:
                index + 1,

              nombre:
                registro.nombre,

              productividad:
                Number(
                  registro.productividad || 0
                ),

            })
          );


      return res.json({

        correcto: true,

        ranking,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/top3-cl:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el Top 3 CL",

      });

    }

  }
);


// ==================================================
// PLAN DE TRABAJO
// ==================================================

app.get(
  "/api/plan-trabajo",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();

      const supervisor =
        req.supervisor;

      const registros =
        (datos.planTrabajo || [])
          .filter(
            (registro) =>
              normalizarSupervisor(
                registro.supervisor
              ) === supervisor
          );


      return res.json({

        correcto: true,

        registros,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/plan-trabajo:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el Plan de Trabajo",

      });

    }

  }
);


// ==================================================
// AVANCE VS PLAN DE TRABAJO
// ==================================================

app.get(
  "/api/avance-plan-trabajo",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


      const planTrabajo =
        datos.planTrabajo || [];


      const resumen =
        datos.resumenPlanTrabajo || [];


      // ============================================
      // CONSTRUIR RESUMEN DE CADA SUPERVISOR
      // ============================================

      const construirRegistro =
        (
          registroResumen
        ) => {

          const claveSupervisor =
            normalizarSupervisor(
              registroResumen.supervisor
            );


          // Colonias detalladas en PLAN DE TRABAJO.

          const colonias =
            planTrabajo.filter(
              (registro) =>
                normalizarSupervisor(
                  registro.supervisor
                ) ===
                claveSupervisor
            );


          const potenciales =
            colonias.reduce(
              (
                total,
                registro
              ) =>
                total +
                Number(
                  registro.potenciales ||
                  0
                ),
              0
            );


          const porVender =
            colonias.reduce(
              (
                total,
                registro
              ) =>
                total +
                Number(
                  registro.porVender ||
                  0
                ),
              0
            );


          return {

            ...registroResumen,

            claveSupervisor,

            // Indicadores de PLAN DE TRABAJO.

            colonias:
              colonias.length,

            potenciales,

            porVender,

          };

        };


      const supervisores =
        resumen.map(
          construirRegistro
        );


      
      // ============================================
      // DIRECCIÓN — TODOS LOS SUPERVISORES
      // ============================================

      if (
        normalizarRol(
          req.rol
        ) === "DIRECCIÓN"
      ) {

        const totales =
          supervisores.reduce(
            (
              acumulado,
              registro
            ) => ({

              colonias:
                acumulado.colonias +
                registro.colonias,

              coloniasAsignadas:
                acumulado.coloniasAsignadas +
                registro.coloniasAsignadas,

              potenciales:
                acumulado.potenciales +
                registro.potenciales,

              porVender:
                acumulado.porVender +
                registro.porVender,

              ventasPlan:
                acumulado.ventasPlan +
                registro.ventasPlan,

              ventasGeneral:
                acumulado.ventasGeneral +
                registro.ventasGeneral,

              meta:
                acumulado.meta +
                registro.meta,

              diferencia:
                acumulado.diferencia +
                registro.diferencia,

              ventaApps:
             acumulado.ventaApps +
              registro.ventaApps,

              ventaMovil:
             acumulado.ventaMovil +
             registro.ventaMovil,

             cortes:
             acumulado.cortes +
             registro.cortes,

            rx:
            acumulado.rx +
            registro.rx,

            }),
            {

              colonias: 0,

              coloniasAsignadas: 0,

              potenciales: 0,

              porVender: 0,

              ventasPlan: 0,

              ventasGeneral: 0,

              meta: 0,

              diferencia: 0,
              
              ventaApps: 0,

              ventaMovil: 0,

              cortes: 0,

              rx: 0,

            }
          );


        totales.avancePorcentaje =
          totales.meta > 0
            ? (
                totales.ventasPlan /
                totales.meta
              ) * 100
            : null;


        return res.json({

          correcto: true,

          supervisores,

          totales,

        });

      }


      // ============================================
      // SUPERVISOR — ÚNICAMENTE SU INFORMACIÓN
      // ============================================

      const supervisor =
        supervisores.find(
          (registro) =>
            registro.claveSupervisor ===
            req.supervisor
        );


      return res.json({

        correcto: true,

        supervisor:
          supervisor || null,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/avance-plan-trabajo:"
      );

      console.error(error);


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el avance del Plan de Trabajo",

      });

    }

  }
);



// ==================================================
// META DEL MISMO DÍA DE LA SEMANA ANTERIOR
// ==================================================

app.get(
  "/api/meta-semana-anterior",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


      const resultado =
        datos
          .resultadoMismoDiaSemanaAnterior ||
        {

          fechaReferencia:
            null,

          total:
            0,

          supervisores:
            [],

        };


      // ============================================
      // RESULTADOS ENCONTRADOS EN LA BASE DE VENTA
      // ============================================

      const mapaResultados =
        new Map(

          resultado.supervisores.map(
            (registro) => [

              normalizarSupervisor(
                registro.supervisor
              ),

              Number(
                registro.resultado ||
                0
              ),

            ]
          )

        );


      // ============================================
      // OBTENER TODOS LOS SUPERVISORES
      // ============================================
      //
      // Se toman desde registros para también incluir
      // a quienes tuvieron cero ventas ese día.
      //
      // ============================================

      const mapaSupervisores =
        new Map();


      for (
        const registro
        of datos.registros || []
      ) {

        const supervisor =
          String(
            registro.supervisor ||
            ""
          ).trim();


        const clave =
          normalizarSupervisor(
            supervisor
          );


        // ==========================================
        // FILTRAR VALORES INVÁLIDOS Y RECUPERACIÓN
        // ==========================================

        if (
          !clave ||
          clave === "0" ||
          clave === "SUPERVISOR" ||
          clave === "TOTAL" ||
          registro.equipoRecuperacion
        ) {
          continue;
        }



        mapaSupervisores.set(
          clave,
          supervisor
        );

      }


      // ============================================
      // CONSTRUIR TABLA DE RESULTADOS
      // ============================================

      const supervisores =
        Array.from(
          mapaSupervisores.entries()
        )
          .map(
            (
              [
                clave,
                supervisor
              ]
            ) => ({

              clave,

              supervisor,

              resultado:
                mapaResultados.get(
                  clave
                ) || 0,

            })
          )
          .sort(
            (
              registroA,
              registroB
            ) =>

              registroB.resultado -
                registroA.resultado ||

              registroA.supervisor
                .localeCompare(
                  registroB.supervisor,
                  "es"
                )
          );


      // ============================================
      // DIRECCIÓN — TODOS LOS SUPERVISORES
      // ============================================

      if (
        normalizarRol(
          req.rol
        ) === "DIRECCIÓN"
      ) {

        const total =
          supervisores.reduce(
            (
              acumulado,
              registro
            ) =>
              acumulado +
              registro.resultado,
            0
          );


        return res.json({

          correcto:
            true,

          fechaReferencia:
            resultado.fechaReferencia,

          total,

          supervisores,

        });

      }


      // ============================================
      // SUPERVISOR — SOLAMENTE SU RESULTADO
      // ============================================

      const supervisor =
        supervisores.find(
          (registro) =>
            registro.clave ===
            req.supervisor
        );


      return res.json({

        correcto:
          true,

        fechaReferencia:
          resultado.fechaReferencia,

        supervisor: {

          nombre:
            supervisor?.supervisor ||
            req.supervisor,

          resultado:
            supervisor?.resultado ||
            0,

        },

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/meta-semana-anterior:"
      );

      console.error(
        error
      );


      return res
        .status(500)
        .json({

          correcto:
            false,

          mensaje:
            "No se pudo cargar la meta del mismo día de la semana anterior",

        });

    }

  }
);

// ==================================================
// RANKING CL SALAMANCA
// ==================================================

app.get(
  "/api/ranking-cl",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR",
    "PROMOTOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


            const registros =
        (datos.registros || [])
          .filter((registro) => !registro.equipoRecuperacion);


      const ranking =
        [...registros]
          .sort(
            (a, b) =>
              Number(
                b.productividad || 0
              ) -
              Number(
                a.productividad || 0
              )
          )
          .slice(0, 3);


      return res.json({

        correcto: true,

        ranking:
          ranking.map(
            (registro, indice) => ({

              posicion:
                indice + 1,

              nombre:
                registro.nombre,

              productividad:
                Number(
                  registro.productividad || 0
                ),

            })
          ),

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/ranking-cl:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el Top 3 CL",

      });

    }

  }
);


// ==================================================
// RANKING COMPLETO CL SALAMANCA
// ==================================================

app.get(
  "/api/ranking-cl-completo",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN",
    "SUPERVISOR",
    "PROMOTOR"
  ),
  async (req, res) => {

    try {

      const datos =
        await leerExcel();


            const registros =
        (datos.registros || [])
          .filter((registro) => !registro.equipoRecuperacion);


      const ranking =
        [...registros]
          .sort(
            (a, b) =>
              Number(
                b.productividad || 0
              ) -
              Number(
                a.productividad || 0
              )
          );


      return res.json({

        correcto: true,

        ranking:
          ranking.map(
            (registro, indice) => ({

              posicion:
                indice + 1,

              supervisor:
                registro.supervisor,

              nombre:
                registro.nombre,

              productividad:
                Number(
                  registro.productividad || 0
                ),

              ventasMesPromotor:
                Number(
                  registro.ventasMesPromotor || 0
                ),

              recuperaciones:
                Number(
                  registro.recuperaciones || 0
                ),

            })
          ),

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/ranking-cl-completo:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el Ranking CL",

      });

    }

  }
);


// ==================================================
// 👤 RESUMEN PERSONAL DEL PROMOTOR
// ==================================================

app.get(
  "/api/promotor/resumen",
  autenticarToken,
  async (req, res) => {

    try {

      // ==========================================
      // VALIDAR ROL
      // ==========================================

      if (
        req.rol !== "PROMOTOR"
      ) {

        return res.status(403).json({

          correcto: false,

          mensaje:
            "Acceso exclusivo para promotores",

        });

      }


      // ==========================================
      // DATOS DEL PROMOTOR DESDE EL TOKEN
      // ==========================================

      const empleado =
        String(
          req.empleado ?? ""
        )
          .trim()
          .toUpperCase();


      const supervisorPromotor =
        String(
          req.supervisorPromotor ?? ""
        )
          .trim()
          .toUpperCase();


      if (!empleado) {

        return res.status(400).json({

          correcto: false,

          mensaje:
            "No se encontró el empleado en la sesión",

        });

      }


      // ==========================================
      // CARGAR EXCEL DESDE MEMORIA
      // ==========================================

      const datos =
        await leerExcel();


      // ==========================================
      // NORMALIZAR NOMBRES
      // ==========================================

     const normalizarNombreComparacion =
  (valor) =>
    String(
      valor ?? ""
    )
      .normalize("NFD")

      // Quitar acentos
      .replace(
        /[\u0300-\u036f]/g,
        ""
      )

      // Espacios raros de Excel
      .replace(
        /\s+/g,
        " "
      )

      .trim()
      .toUpperCase();


    // ==========================================
// IDENTIDADES POSIBLES DEL PROMOTOR
// ==========================================

const empleadoNormalizado =
  normalizarNombreComparacion(
    req.empleado
  );

const nombreDesdeSupervisor =
  normalizarNombreComparacion(
    req.supervisor
  );


const identidadesPromotor =
  [
    empleadoNormalizado,
    nombreDesdeSupervisor,
  ]
    .filter(
      (valor) =>
        valor &&
        valor !== "0"
    );


console.log(
  "👤 IDENTIDADES PROMOTOR:",
  identidadesPromotor
);


      // ==========================================
      // CONSTRUIR MISMO RANKING CL
      // ==========================================

      const registrosRanking =
        (datos.registros || [])

          .filter(
            (registro) => {

              const nombre =
                String(
                  registro.nombre ?? ""
                ).trim();

            


              if (
                !nombre ||
                nombre === "0"
              ) {

                return false;

              }


                           if (registro.equipoRecuperacion) {
                return false;
              }


              const nombreNormalizado =
                normalizarNombreComparacion(
                  nombre
                );


              // EXCLUIR VACANTES
              if (
                nombreNormalizado.includes(
                  "VACANTE"
                )
              ) {

                return false;

              }


              return true;

            }
          )

          .sort(
            (a, b) =>
              Number(
                b.productividad || 0
              ) -
              Number(
                a.productividad || 0
              )
          );


      // ==========================================
      // BUSCAR PROMOTOR DENTRO DEL RANKING
      // ==========================================





      console.log(
  "👤 PROMOTOR BUSCADO:",
  empleadoNormalizado
);

console.log(
  "🏆 TOTAL RANKING:",
  registrosRanking.length
);

console.log(
  "🔎 COINCIDENCIAS GALLEGOS:",
  registrosRanking
    .filter(
      (registro) =>
        normalizarNombreComparacion(
          registro.nombre
        ).includes(
          "GALLEGOS"
        )
    )
    .map(
      (registro) => ({
        nombre:
          registro.nombre,
        supervisor:
          registro.supervisor,
        productividad:
          registro.productividad,
      })
    )
);
      const indicePromotor =
  registrosRanking.findIndex(
    (registro) => {

      const nombreRegistro =
        normalizarNombreComparacion(
          registro.nombre
        );


      return identidadesPromotor.includes(
        nombreRegistro
      );

    }
  );


      if (
        indicePromotor === -1
      ) {

        return res.status(404).json({

          correcto: false,

          mensaje:
            "No se encontró al promotor dentro del Ranking CL",

        });

      }


      const promotor =
        registrosRanking[
          indicePromotor
        ];


      // ==========================================
      // RESPUESTA
      // ==========================================

      return res.json({

        correcto: true,

        promotor: {

          nombre:
            promotor.nombre,

          supervisor:
            supervisorPromotor,

          posicion:
            indicePromotor + 1,

          totalPromotores:
            registrosRanking.length,

          ventas:
            Number(
              promotor.ventasMesPromotor ?? 0
            ),

          recuperaciones:
            Number(
              promotor.recuperaciones ?? 0
            ),

          productividad:
  Number(
    promotor.productividad ?? 0
  ),

ventasMesAnteriorMismoDia:
  Number(
    promotor.ventasMesAnteriorMismoDia ?? 0
  ),

diferenciaVsMesAnterior:
  Number(
    promotor.diferenciaVsMesAnterior ?? 0

    ),  
        },

      });


    } catch (error) {

      console.error(
        "❌ Error en /api/promotor/resumen:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el resumen del promotor",

      });

    }

  }
);


// ==================================================
// 📅 AVANCE SEMANAL PERSONAL DEL PROMOTOR
// ==================================================

app.get(
  "/api/promotor/avance-semanal",
  autenticarToken,
  async (req, res) => {

    try {

      // ==========================================
      // SOLO PROMOTORES
      // ==========================================

      if (
        req.rol !== "PROMOTOR"
      ) {

        return res.status(403).json({

          correcto: false,

          mensaje:
            "Acceso exclusivo para promotores",

        });

      }


      // ==========================================
      // NORMALIZAR NOMBRES
      // ==========================================

      const normalizarNombrePromotor =
        (valor) =>
          String(
            valor ?? ""
          )
            .normalize("NFD")
            .replace(
              /[\u0300-\u036f]/g,
              ""
            )
            .replace(
              /\s+/g,
              " "
            )
            .trim()
            .toUpperCase();


      // ==========================================
      // IDENTIDADES POSIBLES DEL PROMOTOR
      // ==========================================

      const identidadesPromotor =
        [
          normalizarNombrePromotor(
            req.empleado
          ),

          normalizarNombrePromotor(
            req.supervisor
          ),
        ]
          .filter(
            (valor) =>
              valor &&
              valor !== "0"
          );


      const supervisorPromotor =
        normalizarNombrePromotor(
          req.supervisorPromotor
        );


      // ==========================================
      // CARGAR DATOS
      // ==========================================

      const datos =
        await leerExcel();


      const avanceSemanal =
        datos.avanceSemanal || [];


      // ==========================================
      // BUSCAR AL PROMOTOR
      // ==========================================

      const coincidencias =
        avanceSemanal.filter(
          (item) => {

            const nombre =
              normalizarNombrePromotor(
                item.nombre
              );


            return (
              identidadesPromotor.includes(
                nombre
              )
            );

          }
        );


      // ==========================================
      // SI HAY MÁS DE UNA COINCIDENCIA,
      // USAR SU SUPERVISOR COMO RESPALDO
      // ==========================================

      let registroPromotor =
        coincidencias.find(
          (item) =>

            normalizarNombrePromotor(
              item.supervisor
            ) ===
            supervisorPromotor
        );


      // Si no encontró por supervisor,
      // usar la primera coincidencia por nombre.

      if (!registroPromotor) {

        registroPromotor =
          coincidencias[0];

      }


      // ==========================================
      // NO ENCONTRADO
      // ==========================================

      if (!registroPromotor) {

        return res.status(404).json({

          correcto: false,

          mensaje:
            "No se encontró el avance semanal del promotor",

        });

      }


      // ==========================================
      // RESPUESTA
      // ==========================================

      return res.json({

        correcto: true,

        avance: {

          nombre:
            registroPromotor.nombre,

          supervisor:
            registroPromotor.supervisor,

          productividad:
            Number(
              registroPromotor.productividad ?? 0
            ),

          dobles:
            Number(
              registroPromotor.dobles ?? 0
            ),

          triples:
            Number(
              registroPromotor.triples ?? 0
            ),

          movil:
            Number(
              registroPromotor.movil ?? 0
            ),

          netflix:
            Number(
              registroPromotor.netflix ?? 0
            ),

          disney:
            Number(
              registroPromotor.disney ?? 0
            ),

          max:
            Number(
              registroPromotor.max ?? 0
            ),

          rx:
            Number(
              registroPromotor.rx ?? 0
            ),

        },

      });


    } catch (error) {

      console.error(
        "❌ Error en /api/promotor/avance-semanal:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el avance semanal del promotor",

      });

    }

  }
);


// ==================================================
// VENTA VS MES ANTERIOR
// ==================================================

app.get(
  "/api/venta-vs-mes-anterior",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (req, res) => {

    try {

      console.log(
        "📊 CONSULTANDO VENTA VS MES ANTERIOR..."
      );


      const datos =
        leerVentaVsMesAnterior();


      return res.json({

        correcto: true,

        registros:
          datos.registros || [],

        servicios:
          datos.servicios || [],

        canales:
          datos.canales || [],

        meses:
          datos.meses || [],

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/venta-vs-mes-anterior:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar Venta vs Mes Anterior",

      });

    }

  }
);


// ==================================================
// STATUS DE PLANTILLA
// ==================================================

app.get(
  "/api/plantilla",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (req, res) => {

    try {

      console.log(
        "👥 CONSULTANDO STATUS DE PLANTILLA..."
      );


      const datos =
        leerPlantilla();


      return res.json({

        correcto: true,

        registros:
          datos.registros || [],

        total:
          datos.total || 0,

        activos:
          datos.activos || 0,

        vacantes:
          datos.vacantes || 0,

        cobertura:
          Number(
            datos.cobertura || 0
          ),

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/plantilla:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el status de plantilla",

      });

    }

  }
);



// PRODUCTIVIDAD POR ANTIGÜEDAD — DIRECCIÓN
app.get(
  "/api/productividad-antiguedad",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  (req, res) => {
    try {
      return res.json({
        correcto: true,
        ...leerProductividadAntiguedad(),
      });
    } catch (error) {
      console.error(
        "Error en /api/productividad-antiguedad:",
        error
      );

      return res.status(500).json({
        correcto: false,
        mensaje:
          "No se pudo cargar la productividad por antigüedad",
      });
    }
  }
);


// PROMOTORES CON PRODUCTIVIDAD MENOR A 0.80 — DIRECCIÓN
app.get(
  "/api/promotores-productividad-baja",
  autenticarToken,
  async (req, res) => {
    if (normalizarRol(req.rol) !== "DIRECCIÓN") {
      return res.status(403).json({
        correcto: false,
        mensaje: "Acceso exclusivo de Dirección",
      });
    }

    try {
      const datos = await leerPromotoresProductividadBaja();

      return res.json({
        correcto: true,
        ...datos,
      });
    } catch (error) {
      console.error(
        "Error en /api/promotores-productividad-baja:",
        error
      );

      return res.status(500).json({
        correcto: false,
        mensaje:
          "No se pudo cargar el análisis de productividad",
      });
    }
  }
);


// ==================================================
// PROMOTORES CON CERO VENTAS POR DÍA Y CANAL
// ==================================================

app.get(
  "/api/cero-ventas-por-canal",
  autenticarToken,
  async (req, res) => {

    try {

      const rol =
        normalizarRol(
          req.rol
        );


      if (
        rol !== "DIRECCIÓN"
      ) {

        return res.status(403).json({

          correcto: false,

          mensaje:
            "Acceso exclusivo para Dirección",

        });

      }


      const datos =
        leerCeroVentasPorCanal();


      return res.json({

        correcto: true,

        fechaCorte:
          datos.fechaCorte,

        canales:
          datos.canales || [],

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/cero-ventas-por-canal:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar el análisis de promotores con cero ventas",

      });

    }

  }
);


// ==================================================
// CARTERA POR DÍA
// ==================================================

app.get(
  "/api/cartera-por-dia",
  autenticarToken,
  autorizarRoles(
    "DIRECCIÓN"
  ),
  async (req, res) => {

    try {

      console.log(
        "👥 CONSULTANDO CARTERA POR DÍA..."
      );


      const datos =
        leerCarteraPorDia();


      return res.json({

        correcto: true,

        dias:
          datos.dias || [],

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/cartera-por-dia:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar la cartera por día",

      });

    }

  }
);


// ==================================================
// PROYECCIÓN DE CIERRE — DIRECCIÓN
// ==================================================

app.get(
  "/api/proyeccion",
  autenticarToken,
  (req, res) => {

    if (
      req.rol !== "DIRECCIÓN"
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo de Dirección",

      });

    }


    try {

      const datos =
        leerProyeccion();


      return res.json({

        correcto: true,

        encabezados:
          datos.encabezados,

        filas:
          datos.filas,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/proyeccion:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo cargar la proyección",

      });

    }

  }
);


// ==================================================
// DETALLE DE VENTA MENSUAL — DIRECCIÓN
// ==================================================

app.get(
  "/api/detalle-venta-mensual",
  autenticarToken,
  async (req, res) => {

    try {

      const rol =
        normalizarRol(
          req.rol
        );


      if (
        rol !== "DIRECCIÓN"
      ) {

        return res
          .status(403)
          .json({

            correcto: false,

            mensaje:
              "Acceso exclusivo de Dirección",

          });

      }


            const { supervisores } = obtenerEquiposRecuperacion();

      const registros = leerDetalleVentaMensual().filter((registro) =>
        !esEquipoRecuperacion(registro.supervisor, supervisores)
      );


      return res.json({

        correcto: true,

        registros,

      });

    } catch (error) {

      console.error(
        "❌ Error en /api/detalle-venta-mensual:"
      );

      console.error(
        error
      );


      return res
        .status(500)
        .json({

          correcto: false,

          mensaje:
            "No se pudo cargar el detalle de venta mensual",

        });

    }

  }
);


// ==================================================
// DETALLE DIARIO DEL EQUIPO — DIRECCIÓN Y SUPERVISOR
// ==================================================

app.get(
  "/api/detalle-equipo-diario",
  autenticarToken,
  async (
    req,
    res
  ) => {

    try {

            // ============================================
      // VALIDAR ROL Y DETERMINAR SUPERVISOR
      // ============================================

      const rol =
        normalizarRol(
          req.rol
        );


      if (
        rol !== "DIRECCIÓN" &&
        rol !== "SUPERVISOR"
      ) {

        return res
          .status(403)
          .json({

            correcto: false,

            mensaje:
              "No tienes autorización para consultar este detalle",

          });

      }


      // Dirección puede seleccionar cualquier supervisor.
      // El supervisor solamente puede consultar su propio equipo.

      const supervisor =
        rol === "DIRECCIÓN"

          ? String(
              req.query.supervisor ?? ""
            ).trim()

          : String(
              req.supervisor ?? ""
            ).trim();


      if (
        !supervisor ||
        supervisor.length > 160
      ) {

        return res
          .status(400)
          .json({

            correcto: false,

            mensaje:
              "No se encontró un supervisor válido",

          });

      }

   

      // ============================================
      // CONSULTAR DETALLE
      // ============================================

      const detalle =
        await leerDetalleEquipoDiario(
          supervisor
        );


      return res.json({

        correcto:
          true,

        ...detalle,

      });


    } catch (
      error
    ) {

      console.error(
        "❌ Error en /api/detalle-equipo-diario:"
      );

      console.error(
        error
      );


      return res
        .status(
          500
        )
        .json({

          correcto:
            false,

          mensaje:
            error.message ||
            "No se pudo cargar el detalle diario del equipo",

        });

    }

  }
);

// ==================================================
// ACTUALIZAR DATOS — SOLO DIRECCIÓN
// ==================================================

app.post(
  "/api/actualizar-datos",
  autenticarToken,
  async (req, res) => {

    if (
      req.rol !== "DIRECCIÓN"
    ) {

      return res.status(403).json({

        correcto: false,

        mensaje:
          "Acceso exclusivo de Dirección",

      });

    }


    try {

      const resultado =
        await actualizarDatosDesdeSupabase();


      return res.json({

        correcto: true,

        mensaje:
          "Excel y caché actualizados correctamente",

        actualizadoEn:
          resultado.actualizadoEn,

      });

    } catch (error) {

      console.error(
        "❌ Error al actualizar datos:"
      );

      console.error(
        error
      );


      return res.status(500).json({

        correcto: false,

        mensaje:
          "No se pudo actualizar. Se conservan los datos anteriores. Revisa el Excel y vuelve a intentarlo.",

      });

    }

  }
);


// ==================================================
// REEMPLAZAR EXCEL — SOLO DIRECCIÓN
// ==================================================

app.post(
  "/api/subir-excel",

  autenticarToken,

  express.raw({

    type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",

    limit:
      "10mb",

  }),

  async (req, res) => {

    if (
      req.rol !== "DIRECCIÓN"
    ) {

      return res.status(403).json({

        correcto:
          false,

        mensaje:
          "Acceso exclusivo de Dirección",

      });

    }


    try {

      const nombreArchivo =
        decodeURIComponent(
          String(
            req.headers[
              "x-file-name"
            ] || ""
          )
        );


      if (
        !nombreArchivo
          .toLowerCase()
          .endsWith(".xlsx")
      ) {

        return res.status(400).json({

          correcto:
            false,

          mensaje:
            "Selecciona un archivo con extensión .xlsx",

        });

      }


      const resultado =
        await reemplazarExcelEnSupabase(
          req.body
        );


      return res.json({

        correcto:
          true,

        mensaje:
          "Excel reemplazado y caché actualizada correctamente",

        actualizadoEn:
          resultado.actualizadoEn,

        tamanoBytes:
          resultado.tamanoBytes,

      });

    } catch (error) {

      console.error(
        "❌ Error al reemplazar el Excel:"
      );

      console.error(
        error
      );


      const ocupada =
        error.codigo ===
        "ACTUALIZACION_EN_CURSO";


      return res
        .status(
          ocupada
            ? 409
            : 400
        )
        .json({

          correcto:
            false,

          mensaje:
            ocupada
              ? "Ya existe una actualización en curso. Espera unos segundos."
              : error.message ||
                "No se pudo reemplazar el Excel",

        });

    }

  }
);


// ==================================================
// ARCHIVO MAYOR A 10 MB
// ==================================================

app.use(
  (
    error,
    req,
    res,
    next
  ) => {

    if (
      error?.type ===
      "entity.too.large"
    ) {

      return res.status(413).json({

        correcto:
          false,

        mensaje:
          "El archivo supera el límite de 10 MB",

      });

    }


    return next(
      error
    );

  }
);


// ==================================================
// INICIAR SERVIDOR
// ==================================================

async function iniciarServidor() {

  try {

    console.log(
      "☁️ Preparando datos desde Supabase..."
    );


    await descargarExcelDesdeSupabase();


    console.log(
      "✅ Excel listo para utilizar"
    );


    app.listen(
      PORT,
      "0.0.0.0",
      () => {

        console.log(
          "=========================================="
        );

        console.log(
          "🚀 BACKEND SEGUIMIENTO 2.0"
        );

        console.log(
          `🌐 Puerto: ${PORT}`
        );

        console.log(
          "🔐 Autenticación JWT ACTIVADA"
        );

        console.log(
          "🛡️ APIs protegidas"
        );

        console.log(
          "☁️ Excel sincronizado desde Supabase"
        );

        console.log(
          "=========================================="
        );

      }
    );

  } catch (error) {

    console.error(
      "❌ ERROR AL INICIAR EL BACKEND:"
    );

    console.error(
      error
    );

    process.exit(1);

  }

}


iniciarServidor();
