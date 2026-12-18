const XLSX = require("xlsx");

const {
  leerAcumulado,
} = require("./columnasAcumulados");

const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");

// ==================================================
// UBICACIÓN DEL EXCEL
// ==================================================

const RUTA_EXCEL = path.join(
  __dirname,
  "../data/SEGUIMIENTO 2.0.xlsx"
);

const RUTA_EXCEL_SUPABASE = path.join(
  os.tmpdir(),
  "SEGUIMIENTO 2.0.xlsx"
);

// ==================================================
// CACHE DE DATOS
// ==================================================

let datosCacheados = null;
let workbookCacheado = null;
let usuariosCacheados = null;

// Filas convertidas de PANEL RECUPERACION.
// Se comparten entre sus distintos lectores.
let filasPanelRecuperacionCacheadas = null;

// ==================================================
// NOMBRE DE HOJA
// ==================================================

const HOJA_BD_PLAN_TRABAJO =
  "BD PLAN DE TRABAJO";

// ==================================================
// FUNCIONES AUXILIARES
// ==================================================

function limpiarTexto(valor) {
  return String(valor ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function normalizarNombre(valor) {
  return limpiarTexto(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function esValorInvalido(valor) {
  const texto =
    limpiarTexto(valor);

  return (
    !texto ||
    texto === "#N/A" ||
    texto === "#REF!" ||
    texto === "#VALUE!" ||
    texto === "#DIV/0!"
  );
}

function esVacante(valor) {
  const texto = limpiarTexto(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  return /(^|[^A-Z])VACANTES?(?=$|[^A-Z])/.test(texto);
}
// ==================================================
// DESCARGAR EXCEL DESDE SUPABASE
// ==================================================

async function descargarExcelDesdeSupabase() {
  const supabaseUrl =
    process.env.SUPABASE_URL;

  const supabaseSecretKey =
    process.env.SUPABASE_SECRET_KEY;

  // ================================================
  // SI NO HAY SUPABASE
  // ================================================

  if (
    !supabaseUrl ||
    !supabaseSecretKey
  ) {
    console.log(
      "💻 SUPABASE no configurado."
    );

    console.log(
      "📂 Se utilizará el Excel local."
    );

    return;
  }

  console.log(
    "☁️ Descargando Excel desde Supabase..."
  );

  // ================================================
  // DATOS DEL BUCKET Y ARCHIVO
  // ================================================

  const bucket =
    encodeURIComponent(
      "Nombre: mega-data"
    );

  const archivo =
    encodeURIComponent(
      "SEGUIMIENTO 2.0.xlsx"
    );

  // ================================================
  // DESCARGAR ARCHIVO PRIVADO
  // ================================================

  const url =
    `${supabaseUrl}/storage/v1/object/authenticated/${bucket}/${archivo}`;

  console.log(
    "📥 Descargando archivo privado..."
  );

  const respuestaArchivo =
    await fetch(
      url,
      {
        method: "GET",

        headers: {
          apikey:
            supabaseSecretKey,

          Authorization:
            `Bearer ${supabaseSecretKey}`,
        },
      }
    );

  // ================================================
  // VALIDAR RESPUESTA
  // ================================================

  if (!respuestaArchivo.ok) {
    const mensaje =
      await respuestaArchivo.text();

    throw new Error(
      `No se pudo descargar el Excel: HTTP ${respuestaArchivo.status} ${mensaje}`
    );
  }

  // ================================================
  // CONVERTIR A BUFFER
  // ================================================

  const buffer =
    Buffer.from(
      await respuestaArchivo.arrayBuffer()
    );

  const hashExcel =
    crypto
      .createHash("sha256")
      .update(buffer)
      .digest("hex");

  console.log(
    `🔐 SHA-256 Excel: ${hashExcel}`
  );

  // ================================================
  // GUARDAR ARCHIVO TEMPORAL
  // ================================================

  fs.writeFileSync(
    RUTA_EXCEL_SUPABASE,
    buffer
  );

  console.log(
    "✅ Excel descargado desde Supabase"
  );

  console.log(
    `📊 Tamaño: ${(buffer.length / 1024 / 1024).toFixed(2)} MB`
  );

  console.log(
    "📂 Archivo temporal:",
    RUTA_EXCEL_SUPABASE
  );
}

// ==================================================
// CARGAR EXCEL
// ==================================================

function cargarExcel() {
  try {
    // ================================================
    // USAR CACHE SI EL EXCEL YA FUE CARGADO
    // ================================================

    if (workbookCacheado) {
      return workbookCacheado;
    }

    console.log(
      "📂 Cargando Excel:"
    );

    const rutaExcelActual =
      (
        process.env.SUPABASE_URL &&
        process.env.SUPABASE_SECRET_KEY &&
        fs.existsSync(RUTA_EXCEL_SUPABASE)
      )
        ? RUTA_EXCEL_SUPABASE
        : RUTA_EXCEL;

    console.log(
      rutaExcelActual
    );

    workbookCacheado =
      XLSX.readFile(
        rutaExcelActual,
        {
          dense: true,
          cellHTML: false,
          cellFormula: false,
          cellStyles: false,
          cellNF: false,
        }
      );

    console.log(
      "⚡ Excel cargado en memoria"
    );

    return workbookCacheado;

  } catch (error) {
    console.error(
      "❌ Error al abrir el Excel:"
    );

    console.error(
      error.message
    );

    throw error;
  }
}

// ==================================================
// CARGAR EXCEL USUARIOS
// ==================================================

function cargarExcelUsuarios() {

  // USERS utilizará el mismo workbook general.
  // Si todavía no existe, cargarExcel lo abre una
  // sola vez y lo conserva para todo el sistema.

  return cargarExcel();

}

// ==================================================
// LEER USERS
// ==================================================

function obtenerUsuarios() {
  if (usuariosCacheados) {
    return usuariosCacheados;
  }

  const workbook =
    cargarExcelUsuarios();

  const nombreHoja =
    workbook.SheetNames.find(
      (nombre) =>
        nombre.trim().toUpperCase() ===
        "USERS"
    );

  if (!nombreHoja) {
    throw new Error(
      'No se encontró la pestaña "USERS"'
    );
  }

  const hoja =
    workbook.Sheets[
      nombreHoja
    ];

  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );

  const usuarios = [];

// ==================================================
// USERS
//
// B = Empleado
// C = Usuario
// D = Contraseña
// E = Estado
// F = Supervisor
// G = Supervisor Promotor
// H = Rol
// ==================================================

const COLUMNA_EMPLEADO = 1;
const COLUMNA_USUARIO = 2;
const COLUMNA_PASSWORD = 3;
const COLUMNA_ESTADO = 4;
const COLUMNA_SUPERVISOR = 5;
const COLUMNA_SUPERVISOR_PROMOTOR = 6;
const COLUMNA_ROL = 7;

  for (
    let i = 1;
    i < datos.length;
    i++
  ) {
    const fila =
      datos[i];

    const empleado =
      String(
        fila[
          COLUMNA_EMPLEADO
        ] ?? ""
      ).trim();

    const usuario =
      String(
        fila[
          COLUMNA_USUARIO
        ] ?? ""
      ).trim();

    const password =
      String(
        fila[
          COLUMNA_PASSWORD
        ] ?? ""
      ).trim();

    const estado =
      String(
        fila[
          COLUMNA_ESTADO
        ] ?? ""
      ).trim();

    const supervisor =
      String(
        fila[
          COLUMNA_SUPERVISOR
        ] ?? ""
      ).trim();

    const supervisorPromotor =
  String(
    fila[
      COLUMNA_SUPERVISOR_PROMOTOR
    ] ?? ""
  ).trim();

    const rol =
      String(
        fila[
          COLUMNA_ROL
        ] ?? ""
      ).trim();

    if (
      !usuario ||
      !password
    ) {
      continue;
    }

   usuarios.push({

  empleado,
  usuario,
  password,
  estado,
  supervisor,
  supervisorPromotor,
  rol,

});
  }

  console.log(
    `👥 Usuarios encontrados: ${usuarios.length}`
  );

  usuariosCacheados =
    usuarios;

  return usuariosCacheados;
}


function obtenerEquiposRecuperacion() {
  const supervisores = new Set();
  const activos = new Map();

  for (const usuario of obtenerUsuarios()) {
    if (normalizarNombre(usuario.rol) !== "RECUPERACION") continue;

    const clave = normalizarNombre(usuario.supervisor);
    if (!clave || clave === "0") continue;

    supervisores.add(clave);

    if (limpiarTexto(usuario.estado) === "ACTIVO") {
      activos.set(clave, limpiarTexto(usuario.supervisor));
    }
  }

  return { supervisores, activos };
}

function esEquipoRecuperacion(supervisor, supervisores) {
  return supervisores.has(normalizarNombre(supervisor));
}

// ==================================================
// VALIDAR USUARIO
// ==================================================

function validarUsuario(
  usuarioIngresado,
  passwordIngresada
) {
  const usuarios =
    obtenerUsuarios();

  const usuarioNormalizado =
    String(
      usuarioIngresado ?? ""
    )
      .trim()
      .toLowerCase();

  const encontrado =
    usuarios.find(
      (usuario) => {
        const usuarioExcel =
          String(
            usuario.usuario ?? ""
          )
            .trim()
            .toLowerCase();

        return (
          usuarioExcel ===
            usuarioNormalizado &&

          String(
            usuario.password
          ) ===
            String(
              passwordIngresada
            )
        );
      }
    );

  if (!encontrado) {
    return {
      correcto: false,
      mensaje:
        "Usuario o contraseña incorrectos",
    };
  }

  const estado =
    String(
      encontrado.estado ?? ""
    )
      .trim()
      .toUpperCase();

  if (
    estado !== "ACTIVO"
  ) {
    return {
      correcto: false,
      mensaje:
        "Tu usuario se encuentra inactivo",
    };
  }
  

  return {

  correcto: true,

  supervisor:
    encontrado.supervisor,

  supervisorPromotor:
    encontrado.supervisorPromotor,

  empleado:
    encontrado.empleado,

  rol:
    encontrado.rol,

};

}

// ==================================================
// LEER VENTA VS PPTO DESDE VENTA DIARIA POR SUPERVISOR
// ==================================================

function leerVentaVsPpto(hoja) {

  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );


  const mapa =
    new Map();


  for (
    let i = 0;
    i < datos.length;
    i++
  ) {

    const fila =
      datos[i];


    // C = SUPERVISOR
    const supervisor =
      limpiarTexto(
        fila[2]
      );


    // AK = VENTA ACUMULADA
    const ventas =
      Number(
        fila[36]
      );


    // AL = PRESUPUESTO
    const presupuesto =
      Number(
        fila[37]
      );


    if (
      esValorInvalido(
        supervisor
      )
    ) {
      continue;
    }


    if (
      supervisor ===
        "VENTAS POR SUPERVISOR" ||
      supervisor ===
        "SUPERVISOR" ||
      supervisor ===
        "TOTAL"
    ) {
      continue;
    }


    if (
      !Number.isFinite(
        presupuesto
      ) ||
      !Number.isFinite(
        ventas
      )
    ) {
      continue;
    }


    const clave =
      normalizarNombre(
        supervisor
      );


    const presupuestoEntero =
      Math.round(
        presupuesto
      );


    const ventasEnteras =
      Math.round(
        ventas
      );


    const ventasFaltantes =
      Math.max(
        presupuestoEntero -
        ventasEnteras,
        0
      );


    mapa.set(
      clave,
      {
        supervisor,

        presupuesto:
          presupuestoEntero,

        ventas:
          ventasEnteras,

        ventasFaltantes,
      }
    );

  }


  return mapa;

}

// ==================================================
// LEER BD SIN VENTA
// ==================================================

function leerBDSinVenta(hoja) {
  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );

  const mapa =
    new Map();

  let filaEncabezado =
    -1;

  for (
    let i = 0;
    i < datos.length;
    i++
  ) {
    const fila =
      datos[i];

    const contienePromotor =
      fila.some(
        (celda) =>
          limpiarTexto(celda) ===
          "PROMOTOR"
      );

    if (
      contienePromotor
    ) {
      filaEncabezado =
        i;

      break;
    }
  }

  const COLUMNA_DIA_1 = 6;
  const COLUMNA_RX = 37;
  const COLUMNA_VENTAS_MES = 38;

  let columnaPromotor =
    5;

  if (
    filaEncabezado >= 0
  ) {
    const encabezados =
      datos[
        filaEncabezado
      ];

    const indice =
      encabezados.findIndex(
        (celda) =>
          limpiarTexto(celda) ===
          "PROMOTOR"
      );

    if (
      indice >= 0
    ) {
      columnaPromotor =
        indice;
    }
  }

  const inicio =
    filaEncabezado >= 0
      ? filaEncabezado + 1
      : 0;

  for (
    let i = inicio;
    i < datos.length;
    i++
  ) {
    const fila =
      datos[i];

    const nombre =
      limpiarTexto(
        fila[
          columnaPromotor
        ]
      );

    if (
      esValorInvalido(
        nombre
      )
    ) {
      continue;
    }

    if (
      nombre === "PROMOTOR" ||
      nombre === "SUPERVISOR" ||
      nombre === "TOTAL"
    ) {
      continue;
    }

    let diasSinVenta =
      0;

   // ==================================================
// FECHA DEL ÚLTIMO DÍA CERRADO
// ==================================================
//
// Siempre se calcula con el día anterior.
//
// Si hoy es día 1, JavaScript retrocede
// automáticamente al último día del mes anterior.
//
// Ejemplo:
// 1 de octubre → 30 de septiembre
// 1 de marzo → 28 o 29 de febrero
//
// ==================================================

const fechaCorte =
  new Date();

fechaCorte.setHours(
  12,
  0,
  0,
  0
);

fechaCorte.setDate(
  fechaCorte.getDate() - 1
);

const año =
  fechaCorte.getFullYear();

const mes =
  fechaCorte.getMonth();

const ultimoDiaDisponible =
  Math.min(
    fechaCorte.getDate(),
    31
  );

    for (
      let numeroDia =
        ultimoDiaDisponible;

      numeroDia >= 1;

      numeroDia--
    ) {
      const fecha =
        new Date(
          año,
          mes,
          numeroDia
        );

      if (
        fecha.getDay() === 0
      ) {
        continue;
      }

      const columna =
        COLUMNA_DIA_1 +
        (
          numeroDia - 1
        );

      const venta =
        Number(
          fila[columna]
        );

      if (
        Number.isFinite(
          venta
        ) &&
        venta > 0
      ) {
        break;
      }

      diasSinVenta++;
    }

    let recuperaciones =
      Number(
        fila[
          COLUMNA_RX
        ]
      );

    if (
      !Number.isFinite(
        recuperaciones
      )
    ) {
      recuperaciones =
        0;
    }

    let ventasMesPromotor =
      Number(
        fila[
          COLUMNA_VENTAS_MES
        ]
      );

    if (
      !Number.isFinite(
        ventasMesPromotor
      )
    ) {
      ventasMesPromotor =
        0;
    }

    ventasMesPromotor =
      Math.round(
        ventasMesPromotor
      );

    const clavePromotor =
  normalizarNombre(
    nombre
  );

mapa.set(
  clavePromotor,
  {
    diasSinVenta,
    recuperaciones,
    ventasMesPromotor,
         }
      );
    }

  return mapa;
}

// ==================================================
// LEER BD PLAN DE TRABAJO
// ==================================================

function leerBDPlanTrabajo(
  hoja
) {
  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );

  const resultado = [];

  const COLUMNA_SUCURSAL = 3;
  const COLUMNA_COLONIA = 4;
  const COLUMNA_NSE = 5;
  const COLUMNA_POTENCIALES = 8;
  const COLUMNA_ACTIVOS_INTERNET = 10;
  const COLUMNA_PENETRACION = 13;

  for (
    let i = 0;
    i < datos.length;
    i++
  ) {
    const fila =
      datos[i];

    const sucursal =
      limpiarTexto(
        fila[
          COLUMNA_SUCURSAL
        ]
      );

    const colonia =
      limpiarTexto(
        fila[
          COLUMNA_COLONIA
        ]
      );

    const nse =
      limpiarTexto(
        fila[
          COLUMNA_NSE
        ]
      );

    if (
      esValorInvalido(
        sucursal
      )
    ) {
      continue;
    }

    if (
      esValorInvalido(
        colonia
      )
    ) {
      continue;
    }

    if (
      sucursal === "0" ||
      colonia === "0"
    ) {
      continue;
    }

    if (
      sucursal === "SUCURSAL" ||
      colonia === "COLONIA"
    ) {
      continue;
    }

    let potenciales =
      Number(
        fila[
          COLUMNA_POTENCIALES
        ]
      );

    if (
      !Number.isFinite(
        potenciales
      )
    ) {
      potenciales =
        0;
    }

    potenciales =
      Math.round(
        potenciales
      );

    let activosInternet =
      Number(
        fila[
          COLUMNA_ACTIVOS_INTERNET
        ]
      );

    if (
      !Number.isFinite(
        activosInternet
      )
    ) {
      activosInternet =
        0;
    }

    activosInternet =
      Math.round(
        activosInternet
      );

    let penetracion =
      Number(
        fila[
          COLUMNA_PENETRACION
        ]
      );

    if (
      !Number.isFinite(
        penetracion
      )
    ) {
      penetracion =
        0;
    }

    if (
      penetracion > 0 &&
      penetracion <= 1
    ) {
      penetracion =
        penetracion * 100;
    }

    const porVender =
      Math.max(
        potenciales -
        activosInternet,
        0
      );

    resultado.push({
      sucursal,
      colonia,
      nse,
      potenciales,
      activosInternet,
      penetracion,
      porVender,
    });
  }

  const registrosUnicos =
    Array.from(
      new Map(
        resultado.map(
          (registro) => [
            `${registro.sucursal}-${registro.colonia}`,
            registro,
          ]
        )
      ).values()
    );

  console.log(
    "=========================================="
  );

  console.log(
    "📊 BD PLAN DE TRABAJO CARGADO"
  );

  console.log(
    "🏙️ Colonias únicas:",
    registrosUnicos.length
  );

  console.log(
    "=========================================="
  );

  return registrosUnicos;
}

// ==================================================
// LEER RESUMEN PLAN DE TRABAJO
// ==================================================

function leerResumenPlanTrabajo(
  hoja
) {

  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );


  const resultado = [];


  // ==================================================
  // COLUMNAS B:H
  // ==================================================

  const COLUMNA_SUPERVISOR = 1;          // B
  const COLUMNA_CANAL = 2;               // C
  const COLUMNA_COLONIAS_ASIGNADAS = 3;  // D
  const COLUMNA_VENTAS_PLAN = 4;         // E
  const COLUMNA_VENTAS_GENERAL = 5;      // F
  const COLUMNA_META = 6;                // G
  const COLUMNA_DIFERENCIA = 7;          // H
  const COLUMNA_VENTA_APPS = 8;          // I
  const COLUMNA_VENTA_MOVIL = 9;         // J
  const COLUMNA_CORTES = 10;             // K
  const COLUMNA_RX = 11;                 // L


  // ==================================================
  // CONVERTIR A NÚMERO SEGURO
  // ==================================================

  const numeroSeguro =
    (valor) => {

      const numero =
        Number(valor);


      return Number.isFinite(numero)
        ? numero
        : 0;

    };


  // ==================================================
  // RECORRER FILAS
  // ==================================================

  for (
    let i = 0;
    i < datos.length;
    i++
  ) {

    const fila =
      datos[i];


    const supervisor =
      limpiarTexto(
        fila[
          COLUMNA_SUPERVISOR
        ]
      );


    // Ignorar encabezados y filas vacías.

    if (
      esValorInvalido(
        supervisor
      ) ||
      supervisor === "SUPERVISOR" ||
      supervisor === "TOTAL"
    ) {

      continue;

    }


    const ventasPlan =
      numeroSeguro(
        fila[
          COLUMNA_VENTAS_PLAN
        ]
      );


    const meta =
      numeroSeguro(
        fila[
          COLUMNA_META
        ]
      );


    resultado.push({

      supervisor,

      canal:
        limpiarTexto(
          fila[
            COLUMNA_CANAL
          ]
        ),

      coloniasAsignadas:
        numeroSeguro(
          fila[
            COLUMNA_COLONIAS_ASIGNADAS
          ]
        ),

      ventasPlan,

      ventasGeneral:
        numeroSeguro(
          fila[
            COLUMNA_VENTAS_GENERAL
          ]
        ),

      meta,

      diferencia:
        numeroSeguro(
          fila[
            COLUMNA_DIFERENCIA
          ]
        ),

      ventaApps:
  numeroSeguro(
    fila[
      COLUMNA_VENTA_APPS
    ]
  ),

ventaMovil:
  numeroSeguro(
    fila[
      COLUMNA_VENTA_MOVIL
    ]
  ),

cortes:
  numeroSeguro(
    fila[
      COLUMNA_CORTES
    ]
  ),

rx:
  numeroSeguro(
    fila[
      COLUMNA_RX
    ]
  ),

      avancePorcentaje:
        meta > 0
          ? (
              ventasPlan /
              meta
            ) * 100
          : null,

    });

  }


  console.log(
    "=========================================="
  );

  console.log(
    "🎯 RESUMEN PLAN DE TRABAJO:",
    resultado.length,
    "supervisores"
  );

  console.log(
    "=========================================="
  );


  return resultado;

}

// ==================================================
// LEER BD AVANCE SEMANAL
// ==================================================

function leerAvanceSemanal(hoja) {
  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );

  const registros = [];

  for (
    let i = 0;
    i < datos.length;
    i++
  ) {
    const fila =
      datos[i];

    const supervisor =
      limpiarTexto(
        fila[0]
      );

    const nombre =
      limpiarTexto(
        fila[3]
      );

    if (
      supervisor === "SUP" ||
      nombre === "PROMOTOR"
    ) {
      continue;
    }

    if (
      esValorInvalido(
        supervisor
      ) ||
      esValorInvalido(
        nombre
      )
    ) {
      continue;
    }

    const productividad =
      Number(
        fila[4]
      );

    const dobles =
      Number(
        fila[5]
      );

    const triples =
      Number(
        fila[6]
      );

    const movil =
      Number(
        fila[7]
      );

    const netflix =
      Number(
        fila[8]
      );

    const disney =
      Number(
        fila[9]
      );

    const max =
      Number(
        fila[10]
      );

     const rx =
       Number(
        fila[11]
      );

    registros.push({
      supervisor,
      nombre,

      productividad:
        Number.isFinite(
          productividad
        )
          ? productividad
          : 0,

      dobles:
        Number.isFinite(
          dobles
        )
          ? dobles
          : 0,

      triples:
        Number.isFinite(
          triples
        )
          ? triples
          : 0,

      movil:
        Number.isFinite(
          movil
        )
          ? movil
          : 0,

      netflix:
        Number.isFinite(
          netflix
        )
          ? netflix
          : 0,

      disney:
        Number.isFinite(
          disney
        )
          ? disney
          : 0,

      max:
        Number.isFinite(
          max
        )
          ? max
          : 0,

      rx:
  Number.isFinite(
    rx
  )
    ? rx
    : 0,
    });
  }

  console.log(
    "📊 AVANCE SEMANAL CARGADO:",
    registros.length,
    "promotores"
  );

  return registros;
}

// ==================================================
// LEER DÍAS HÁBILES DESDE PRODUCTIVIDAD
// ==================================================

function leerDiasHabiles(
  hojaProduccion
) {
  const datos =
    XLSX.utils.sheet_to_json(
      hojaProduccion,
      {
        header: 1,
        defval: "",
      }
    );

  const diasHabilesTotales =
    Number(
      datos[0]?.[7] ?? 0
    );

  const diasHabilesTranscurridos =
    Number(
      datos[1]?.[7] ?? 0
    );

  const diasHabilesRestantes =
    Math.max(
      diasHabilesTotales -
      diasHabilesTranscurridos,
      0
    );

  console.log(
    "📅 DÍAS HÁBILES:",
    {
      totales:
        diasHabilesTotales,

      transcurridos:
        diasHabilesTranscurridos,

      restantes:
        diasHabilesRestantes,
    }
  );

  return {
    diasHabilesTotales,
    diasHabilesTranscurridos,
    diasHabilesRestantes,
  };
}

// ==================================================
// LEER REGISTROS DE PRODUCTIVIDAD
// ==================================================

function leerRegistros(
  hojaProduccion,
  hojaSinVenta,
  hojaVentaVsPpto,
  diasHabiles,
  mapaMesAnterior
) {
  const datos =
    XLSX.utils.sheet_to_json(
      hojaProduccion,
      {
        header: 1,
        defval: "",
      }
    );

  const datosSinVenta =
    leerBDSinVenta(
      hojaSinVenta
    );

  const mapaVentaVsPpto =
    leerVentaVsPpto(
      hojaVentaVsPpto
    );

  const registros = [];

  let supervisorActual =
    "";

  for (
    let i = 0;
    i < datos.length;
    i++
  ) {
    const fila =
      datos[i];

    const columnaA =
      limpiarTexto(
        fila[0]
      );

    const columnaF =
      limpiarTexto(
        fila[5]
      );

    const columnaG =
  fila[6];

    const columnaH =
      fila[7];

    if (
      columnaF ===
      "SUPERVISOR"
    ) {
      const nombreSupervisor =
        limpiarTexto(
          fila[7]
        );

      if (
        nombreSupervisor &&
        !esValorInvalido(
          nombreSupervisor
        )
      ) {
        supervisorActual =
          nombreSupervisor;
      }

      continue;
    }

    if (
      columnaF ===
      "PROMOTOR"
    ) {
      continue;
    }

    if (
      columnaA &&
      !esValorInvalido(
        columnaA
      )
    ) {
      supervisorActual =
        columnaA;
    }

    const nombrePromotor =
      columnaF;

    if (
      !nombrePromotor
    ) {
      continue;
    }

    if (
  esValorInvalido(nombrePromotor) ||
  esVacante(nombrePromotor)
      ) {
  continue;
     }

    if (
      nombrePromotor ===
        "SUPERVISOR" ||
      nombrePromotor ===
        "PROMOTOR"
    ) {
      continue;
    }

    const productividad =
      typeof columnaH === "number"
        ? columnaH
        : Number(
            columnaH
          );

    const diasAntiguedad =
  Number(
    columnaG ?? 0
  );

    if (
      !supervisorActual
    ) {
      continue;
    }

    if (
      !Number.isFinite(
        productividad
      )
    ) {
      continue;
    }

    const clavePromotorSinVenta =
  normalizarNombre(
    nombrePromotor
  );

const datosPromotor =
  datosSinVenta.get(
    clavePromotorSinVenta
  );

    const diasSinVenta =
      datosPromotor
        ?.diasSinVenta ??
      0;

    const recuperaciones =
      datosPromotor
        ?.recuperaciones ??
      0;

    const ventasMesPromotor =
      datosPromotor
        ?.ventasMesPromotor ??
      0;



    // ==================================================
// VS MISMO DÍA MES ANTERIOR
// ==================================================

const clavePromotor =
  normalizarNombre(
    nombrePromotor
  );


const ventasMesAnteriorMismoDia =
  Math.round(
    Number(
      mapaMesAnterior?.get(
        clavePromotor
      ) ?? 0
    )
  );


const diferenciaVsMesAnterior =
  ventasMesPromotor -
  ventasMesAnteriorMismoDia;

    const claveSupervisor =
      normalizarNombre(
        supervisorActual
      );

    const datosPpto =
      mapaVentaVsPpto.get(
        claveSupervisor
      );

    const presupuesto =
      Math.round(
        Number(
          datosPpto?.presupuesto ??
          0
        )
      );

    const ventasMes =
      Math.round(
        Number(
          datosPpto?.ventas ??
          0
        )
      );

    const ventasFaltantes =
      Math.round(
        Number(
          datosPpto?.ventasFaltantes ??
          0
        )
      );

    const diasHabilesRestantes =
      diasHabiles.diasHabilesRestantes;

    const ventasPorDia =
      diasHabilesRestantes > 0
        ? Math.ceil(
            ventasFaltantes /
            diasHabilesRestantes
          )
        : ventasFaltantes;

    registros.push({
      supervisor:
        supervisorActual,

      nombre:
        nombrePromotor,

      diasAntiguedad:
  Number.isFinite(
    diasAntiguedad
  )
    ? Math.round(
        diasAntiguedad
      )
    : 0,

      productividad,

      diasSinVenta,

      recuperaciones,

      ventasMesPromotor,

      ventasMesAnteriorMismoDia,

      diferenciaVsMesAnterior,

      presupuesto,

      ventasMes,

      ventasFaltantes,

      diasHabilesRestantes,

      ventasPorDia,
    });
  }

  return Array.from(
    new Map(
      registros.map(
        (registro) => [
          `${registro.supervisor}-${registro.nombre}`,
          registro,
        ]
      )
    ).values()
  );
}

// ==================================================
// RANKING DE SUPERVISORES + AVANCE DE SERVICIOS
// ==================================================
//
// Hoja: VENTA DIARIA POR SUPERVISOR
//
// RANKING:
// C = Supervisor
// E = Productividad
// Desde fila 19
//
// AVANCE SERVICIOS:
// C3:C15 = Supervisor
// AN = Móvil
// AO = Netflix
// AP = Disney+
// AQ = MAX
//
// ==================================================

function leerRankingSupervisores(
  hoja,
  supervisoresRecuperacion
) {

  const datos =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );


  // ==================================================
  // MAPA DE AVANCE DE SERVICIOS
  // ==================================================

  const mapaServicios =
    new Map();


  // C = índice 2
  const COLUMNA_SUPERVISOR_SERVICIOS = 2;

  // AN = índice 39
  const COLUMNA_MOVIL = 39;

  // AO = índice 40
  const COLUMNA_NETFLIX = 40;

  // AP = índice 41
  const COLUMNA_DISNEY = 41;

  // AQ = índice 42
  const COLUMNA_MAX = 42;


  // Excel filas 3 a 15
  // JS índices 2 a 14

  for (
    let i = 2;
    i <= 14;
    i++
  ) {

    const fila =
      datos[i] || [];


    const supervisor =
      limpiarTexto(
        fila[
          COLUMNA_SUPERVISOR_SERVICIOS
        ]
      );


    if (
      esValorInvalido(
        supervisor
      )
    ) {

      continue;

    }


    if (
      supervisor === "SUPERVISOR" ||
      supervisor === "TOTAL"
    ) {

      continue;

    }


    let movil =
      Number(
        fila[
          COLUMNA_MOVIL
        ]
      );


    let netflix =
      Number(
        fila[
          COLUMNA_NETFLIX
        ]
      );


    let disney =
      Number(
        fila[
          COLUMNA_DISNEY
        ]
      );


    let max =
      Number(
        fila[
          COLUMNA_MAX
        ]
      );


    if (
      !Number.isFinite(
        movil
      )
    ) {

      movil = 0;

    }


    if (
      !Number.isFinite(
        netflix
      )
    ) {

      netflix = 0;

    }


    if (
      !Number.isFinite(
        disney
      )
    ) {

      disney = 0;

    }


    if (
      !Number.isFinite(
        max
      )
    ) {

      max = 0;

    }


    mapaServicios.set(
      normalizarNombre(
        supervisor
      ),
      {

        movil:
          Math.round(
            movil
          ),

        netflix:
          Math.round(
            netflix
          ),

        disney:
          Math.round(
            disney
          ),

        max:
          Math.round(
            max
          ),

      }
    );

  }


  // ==================================================
  // RANKING
  // ==================================================

  const ranking = [];


  // Fila 3 en Excel
const FILA_INICIO = 2;


// AW = índice 48
const COLUMNA_SUPERVISOR = 48;


// AY = índice 50
// Productividad individual incluyendo RX
const COLUMNA_PRODUCTIVIDAD = 50;


  for (
    let i = FILA_INICIO;
    i < datos.length;
    i++
  ) {

    const fila =
      datos[i];


    const supervisor =
      limpiarTexto(
        fila[
          COLUMNA_SUPERVISOR
        ]
      );


    const productividad =
      Number(
        fila[
          COLUMNA_PRODUCTIVIDAD
        ]
      );


    if (
      esValorInvalido(
        supervisor
      )
    ) {

      continue;

    }


    if (
      supervisor ===
      "SUPERVISOR"
    ) {

      continue;

    }


       if (esEquipoRecuperacion(supervisor, supervisoresRecuperacion)) {
      continue;
    }


    if (
      !Number.isFinite(
        productividad
      )
    ) {

      continue;

    }


    const servicios =
      mapaServicios.get(
        normalizarNombre(
          supervisor
        )
      ) || {
        movil: 0,
        netflix: 0,
        disney: 0,
        max: 0,
      };


    ranking.push({

      supervisor,

      productividad,

      movil:
        servicios.movil,

      netflix:
        servicios.netflix,

      disney:
        servicios.disney,

      max:
        servicios.max,

    });

  }


  // ==================================================
  // ELIMINAR DUPLICADOS
  // ==================================================

  const rankingUnico =
    Array.from(
      new Map(
        ranking.map(
          (registro) => [
            registro.supervisor,
            registro,
          ]
        )
      ).values()
    );


  // ==================================================
  // ORDENAR MAYOR → MENOR
  // ==================================================

  rankingUnico.sort(
    (
      supervisorA,
      supervisorB
    ) =>
      supervisorB.productividad -
      supervisorA.productividad
  );


  // ==================================================
  // ASIGNAR POSICIÓN
  // ==================================================

  const resultado =
    rankingUnico.map(
      (
        registro,
        index
      ) => ({

        ...registro,

        posicion:
          index + 1,

      })
    );


  console.log(
    "🏆 RANKING SUPERVISORES + SERVICIOS:",
    resultado
  );


  return resultado;

}

// ==================================================
// 👥 STATUS DE PLANTILLA
// ==================================================

function leerPlantilla() {
  try {
    const workbook =
      cargarExcel();

    const nombreHoja =
      workbook.SheetNames.find(
        (nombre) =>
          String(nombre)
            .trim()
            .toUpperCase() ===
          "PLANTILLA"
      );

    if (!nombreHoja) {
      throw new Error(
        'No se encontró la hoja "PLANTILLA"'
      );
    }

    const hoja =
      workbook.Sheets[
        nombreHoja
      ];

    const datos =
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
        }
      );

    const COLUMNA_PUESTO = 23;
    const COLUMNA_TOTAL = 24;
    const COLUMNA_ACT = 25;
    const COLUMNA_VAC = 26;
    const COLUMNA_TOT = 27;

    const registros = [];

    for (
      let i = 0;
      i < datos.length;
      i++
    ) {
      const fila =
        datos[i];

      const puesto =
        limpiarTexto(
          fila[COLUMNA_PUESTO]
        );

      if (
        !puesto ||
        puesto === "PUESTO"
      ) {
        continue;
      }

      let total =
        Number(
          fila[COLUMNA_TOTAL]
        );

      if (
        !Number.isFinite(total)
      ) {
        total = 0;
      }

      let activos =
        Number(
          fila[COLUMNA_ACT]
        );

      if (
        !Number.isFinite(activos)
      ) {
        activos = 0;
      }

      let vacantes =
        Number(
          fila[COLUMNA_VAC]
        );

      if (
        !Number.isFinite(vacantes)
      ) {
        vacantes = 0;
      }

      let tot =
        Number(
          fila[COLUMNA_TOT]
        );

      if (
        !Number.isFinite(tot)
      ) {
        tot = total;
      }

      registros.push({
        puesto,

        total:
          Math.round(total),

        activos:
          Math.round(activos),

        vacantes:
          Math.round(vacantes),

        tot:
          Math.round(tot),
      });
    }

    const totalGeneral =
      registros.reduce(
        (
          acumulado,
          registro
        ) =>
          acumulado +
          registro.total,
        0
      );

    const activosGeneral =
      registros.reduce(
        (
          acumulado,
          registro
        ) =>
          acumulado +
          registro.activos,
        0
      );

    const vacantesGeneral =
      registros.reduce(
        (
          acumulado,
          registro
        ) =>
          acumulado +
          registro.vacantes,
        0
      );

    const cobertura =
      totalGeneral > 0
        ? (
            activosGeneral /
            totalGeneral
          ) * 100
        : 0;

    console.log(
      "=========================================="
    );

    console.log(
      "👥 STATUS DE PLANTILLA"
    );

    console.log(
      "TOTAL:",
      totalGeneral
    );

    console.log(
      "ACTIVOS:",
      activosGeneral
    );

    console.log(
      "VACANTES:",
      vacantesGeneral
    );

    console.log(
      "COBERTURA:",
      cobertura.toFixed(2) + "%"
    );

    console.log(
      "=========================================="
    );

    return {
      registros,

      total:
        totalGeneral,

      activos:
        activosGeneral,

      vacantes:
        vacantesGeneral,

      cobertura,
    };

  } catch (error) {
    console.error(
      "❌ ERROR EN STATUS DE PLANTILLA:",
      error
    );

    return {
      registros: [],
      total: 0,
      activos: 0,
      vacantes: 0,
      cobertura: 0,
    };
  }
}

// ==================================================
// 📊 VENTA VS MES ANTERIOR
// ==================================================

function leerVentaVsMesAnterior() {
  try {
    const workbook =
      cargarExcel();

    // ==================================================
    // NORMALIZAR TEXTO PARA BUSCAR HOJAS Y ENCABEZADOS
    // ==================================================

    const normalizarEncabezado = (
      valor
    ) =>
      String(valor ?? "")
        .trim()
        .normalize("NFD")
        .replace(
          /[\u0300-\u036f]/g,
          ""
        )
        .toUpperCase()
        .replace(
          /\s+/g,
          " "
        );

    // ==================================================
    // BUSCAR UNA HOJA ACEPTANDO NOMBRES ALTERNATIVOS
    // ==================================================

    const buscarHoja = (
      nombresPermitidos
    ) => {
      const permitidos =
        nombresPermitidos.map(
          normalizarEncabezado
        );

      const nombreEncontrado =
        workbook.SheetNames.find(
          (nombre) =>
            permitidos.includes(
              normalizarEncabezado(
                nombre
              )
            )
        );

      if (!nombreEncontrado) {
        return null;
      }

      return {
        nombre:
          nombreEncontrado,

        hoja:
          workbook.Sheets[
            nombreEncontrado
          ],
      };
    };

    // Aceptamos ambos nombres para protegernos
    // si una versión del Excel todavía contiene "BD".

    const hojaActual =
      buscarHoja([
        "ACUMULADO VENTA MES",
        "BD ACUMULADO VENTA MES",
      ]);

    const hojaAnterior =
      buscarHoja([
        "ACUMULADO VENTA MES ANTERIOR",
        "BD ACUMULADO VENTA MES ANTERIOR",
      ]);

    if (!hojaActual) {
      throw new Error(
        'No se encontró la hoja "ACUMULADO VENTA MES"'
      );
    }

    if (!hojaAnterior) {
      throw new Error(
        'No se encontró la hoja "ACUMULADO VENTA MES ANTERIOR"'
      );
    }

    // ==================================================
    // CONVERTIR LAS DOS HOJAS A MATRICES
    // ==================================================

    const convertirHoja = (
      hoja
    ) =>
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
          raw: true,
        }
      );

    const datosActuales =
      convertirHoja(
        hojaActual.hoja
      );

    const datosAnteriores =
      convertirHoja(
        hojaAnterior.hoja
      );

    // ==================================================
    // LOCALIZAR ENCABEZADOS AUTOMÁTICAMENTE
    // ==================================================

    const localizarColumnas = (
      datos,
      nombreHoja
    ) => {
      const limiteBusqueda =
        Math.min(
          datos.length,
          25
        );

      for (
        let filaIndex = 0;
        filaIndex <
        limiteBusqueda;
        filaIndex++
      ) {
        const encabezados =
          (
            datos[
              filaIndex
            ] || []
          ).map(
            normalizarEncabezado
          );

        const buscarIndice = (
          opciones
        ) =>
          encabezados.findIndex(
            (encabezado) =>
              opciones.includes(
                encabezado
              )
          );

        // En estas bases NEGOCIO equivale al servicio.
        const indiceServicio =
          buscarIndice([
            "SERVICIO",
            "NEGOCIO",
            "TIPO SERVICIO",
          ]);

        const indiceCanal =
          buscarIndice([
            "CANAL",
            "CANAL VENTA",
            "TIPO CANAL",
          ]);

        const indiceFecha =
          buscarIndice([
            "FECHA VENTA",
            "FECHA DE VENTA",
            "FECHA",
          ]);

        if (
          indiceServicio >= 0 &&
          indiceCanal >= 0 &&
          indiceFecha >= 0
        ) {
          return {
            filaEncabezados:
              filaIndex,

            indiceServicio,
            indiceCanal,
            indiceFecha,
          };
        }
      }

      throw new Error(
        `No se localizaron las columnas SERVICIO/NEGOCIO, CANAL y FECHA VENTA en "${nombreHoja}"`
      );
    };

    const columnasActuales =
      localizarColumnas(
        datosActuales,
        hojaActual.nombre
      );

    const columnasAnteriores =
      localizarColumnas(
        datosAnteriores,
        hojaAnterior.nombre
      );

    // ==================================================
    // CONVERTIR FECHAS DE EXCEL, DATE O TEXTO
    // ==================================================

    const convertirFecha = (
      valor
    ) => {
      if (
        valor instanceof Date &&
        !Number.isNaN(
          valor.getTime()
        )
      ) {
        return new Date(
          valor.getFullYear(),
          valor.getMonth(),
          valor.getDate()
        );
      }

      if (
        typeof valor ===
          "number" &&
        Number.isFinite(
          valor
        )
      ) {
        const fechaExcel =
          XLSX.SSF.parse_date_code(
            valor
          );

        if (fechaExcel) {
          return new Date(
            fechaExcel.y,
            fechaExcel.m - 1,
            fechaExcel.d
          );
        }
      }

      const texto =
        String(valor ?? "")
          .trim();

      if (!texto) {
        return null;
      }

      // Formatos:
      // DD/MM/AAAA
      // DD-MM-AAAA
      // DD.MM.AAAA

      const partes =
        texto.match(
          /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/
        );

      if (partes) {
        const dia =
          Number(partes[1]);

        const mes =
          Number(partes[2]);

        let anio =
          Number(partes[3]);

        if (anio < 100) {
          anio += 2000;
        }

        const fecha =
          new Date(
            anio,
            mes - 1,
            dia
          );

        if (
          !Number.isNaN(
            fecha.getTime()
          )
        ) {
          return fecha;
        }
      }

      const fechaDirecta =
        new Date(texto);

      if (
        !Number.isNaN(
          fechaDirecta.getTime()
        )
      ) {
        return new Date(
          fechaDirecta.getFullYear(),
          fechaDirecta.getMonth(),
          fechaDirecta.getDate()
        );
      }

      return null;
    };

    // ==================================================
    // EXTRAER REGISTROS VÁLIDOS
    // ==================================================

    const extraerVentas = (
      datos,
      columnas
    ) => {
      const ventas = [];

      for (
        let i =
          columnas.filaEncabezados +
          1;
        i < datos.length;
        i++
      ) {
        const fila =
          datos[i] || [];

        const servicio =
          limpiarTexto(
            fila[
              columnas
                .indiceServicio
            ]
          );

        const canal =
          limpiarTexto(
            fila[
              columnas
                .indiceCanal
            ]
          );

        const fecha =
          convertirFecha(
            fila[
              columnas
                .indiceFecha
            ]
          );

        if (
          !servicio ||
          !canal ||
          !fecha
        ) {
          continue;
        }

        if (
          servicio ===
            "SERVICIO" ||
          servicio ===
            "NEGOCIO" ||
          canal ===
            "CANAL"
        ) {
          continue;
        }

        ventas.push({
          servicio,
          canal,
          fecha,
        });
      }

      return ventas;
    };

    const ventasActuales =
      extraerVentas(
        datosActuales,
        columnasActuales
      );

    const ventasAnteriores =
      extraerVentas(
        datosAnteriores,
        columnasAnteriores
      );

    if (
      ventasActuales.length ===
      0
    ) {
      throw new Error(
        `La hoja "${hojaActual.nombre}" no contiene ventas válidas`
      );
    }

    // ==================================================
    // DETERMINAR EL CORTE DEL MES ACTUAL
    // ==================================================

    const ultimaFechaActual =
      ventasActuales.reduce(
        (
          fechaMayor,
          venta
        ) =>
          !fechaMayor ||
          venta.fecha >
            fechaMayor
            ? venta.fecha
            : fechaMayor,
        null
      );

    const diaCorte =
      ultimaFechaActual.getDate();

    /*
      Ejemplo:

      Si la última venta actual es del día 15,
      comparamos contra las ventas del mes
      anterior acumuladas únicamente hasta
      el día 15.
    */

    const ventasActualesAlCorte =
      ventasActuales.filter(
        (venta) =>
          venta.fecha.getDate() <=
          diaCorte
      );

    const ventasAnterioresAlCorte =
      ventasAnteriores.filter(
        (venta) =>
          venta.fecha.getDate() <=
          diaCorte
      );

    // ==================================================
    // NOMBRES DE LOS MESES
    // El frontend espera primero anterior y luego actual.
    // ==================================================

    const formatearMes = (
      fecha
    ) => {
      const texto =
        new Intl.DateTimeFormat(
          "es-MX",
          {
            month: "long",
            year: "numeric",
          }
        ).format(fecha);

      return texto
        .charAt(0)
        .toUpperCase() +
        texto.slice(1);
    };

    const fechaMesActual =
      ultimaFechaActual;

    const fechaReferenciaAnterior =
      ventasAnteriores.length > 0
        ? ventasAnteriores[0]
            .fecha
        : new Date(
            fechaMesActual.getFullYear(),
            fechaMesActual.getMonth() -
              1,
            1
          );

    const mesAnterior =
      formatearMes(
        fechaReferenciaAnterior
      );

    const mesActual =
      formatearMes(
        fechaMesActual
      );

    // ==================================================
    // AGRUPAR POR SERVICIO + CANAL + MES
    // ==================================================

    const agrupados =
      new Map();

    const acumular = (
      ventas,
      mes
    ) => {
      for (
        const venta of ventas
      ) {
        const clave =
          `${venta.servicio}||${venta.canal}||${mes}`;

        if (
          !agrupados.has(
            clave
          )
        ) {
          agrupados.set(
            clave,
            {
              servicio:
                venta.servicio,

              canal:
                venta.canal,

              ventas: 0,

              mes,
            }
          );
        }

        agrupados.get(
          clave
        ).ventas += 1;
      }
    };

    acumular(
      ventasAnterioresAlCorte,
      mesAnterior
    );

    acumular(
      ventasActualesAlCorte,
      mesActual
    );

    const registros = [
      ...agrupados.values(),
    ].sort(
      (a, b) =>
        a.servicio.localeCompare(
          b.servicio,
          "es"
        ) ||
        a.canal.localeCompare(
          b.canal,
          "es"
        ) ||
        a.mes.localeCompare(
          b.mes,
          "es"
        )
    );

    const servicios = [
      ...new Set(
        registros.map(
          (registro) =>
            registro.servicio
        )
      ),
    ].sort(
      (
        a,
        b
      ) =>
        a.localeCompare(
          b,
          "es"
        )
    );

    const canales = [
      ...new Set(
        registros.map(
          (registro) =>
            registro.canal
        )
      ),
    ].sort(
      (
        a,
        b
      ) =>
        a.localeCompare(
          b,
          "es"
        )
    );

    const meses = [
      mesAnterior,
      mesActual,
    ];

    console.log(
      "=========================================="
    );

    console.log(
      "📊 VENTA VS MES ANTERIOR — CALCULADA"
    );

    console.log(
      "📄 HOJA ACTUAL:",
      hojaActual.nombre
    );

    console.log(
      "📄 HOJA ANTERIOR:",
      hojaAnterior.nombre
    );

    console.log(
      "📅 DÍA DE CORTE:",
      diaCorte
    );

    console.log(
      "📦 VENTAS ANTERIORES AL CORTE:",
      ventasAnterioresAlCorte.length
    );

    console.log(
      "📦 VENTAS ACTUALES AL CORTE:",
      ventasActualesAlCorte.length
    );

    console.log(
      "📦 REGISTROS AGRUPADOS:",
      registros.length
    );

    console.log(
      "🛠️ SERVICIOS:",
      servicios
    );

    console.log(
      "📡 CANALES:",
      canales
    );

    console.log(
      "📅 MESES:",
      meses
    );

    console.log(
      "=========================================="
    );

    return {
      registros,
      servicios,
      canales,
      meses,
    };
  } catch (error) {
    console.error(
      "❌ ERROR EN VENTA VS MES ANTERIOR:",
      error
    );

    return {
      registros: [],
      servicios: [],
      canales: [],
      meses: [],
    };
  }
}

   
// PRODUCTIVIDAD POR ANTIGÜEDAD
// PRODUCTIVIDAD: D = ID vendedor, F = nombre, G = días,
// H = productividad venta + RX, AO = productividad venta.
// PLANTILLA: A = ID vendedor, G = puesto, L = estatus.
function leerProductividadAntiguedad() {
  const workbook = cargarExcel();
  const productividad = workbook.Sheets["PRODUCTIVIDAD"];
  const plantilla = workbook.Sheets["PLANTILLA"];

  if (!productividad || !plantilla) {
    throw new Error("Faltan las hojas PRODUCTIVIDAD o PLANTILLA");
  }

  const filasPlantilla = XLSX.utils.sheet_to_json(plantilla, {
    header: 1,
    defval: "",
  });

  const personas = new Map();

  for (const fila of filasPlantilla.slice(1)) {
    const id = String(fila[0] ?? "").trim();

    if (id) {
      personas.set(id, {
        puesto: normalizarNombre(fila[6]),
        estado: normalizarNombre(fila[11]),
      });
    }
  }

  const canales = ["CAM", "PDV", "EMP", "REC", "POOL"];

  const acumulados = new Map(
    canales.map((canal) => [canal, {
      menos45: { promotores: 0, venta: 0, ventaRx: 0 },
      mas45: { promotores: 0, venta: 0, ventaRx: 0 },
    }])
  );

  const vistos = new Set();

  const filas = XLSX.utils.sheet_to_json(productividad, {
    header: 1,
    defval: "",
  });

  for (const fila of filas.slice(7)) {
    const id = String(fila[3] ?? "").trim();
    const nombre = limpiarTexto(fila[5]);
    const persona = personas.get(id);
    const dias = fila[6];
    const venta = fila[40];   // AO
    const ventaRx = fila[7];  // H

    if (
      !id || vistos.has(id) || !persona ||
      persona.estado !== "ACTIVO" ||
      !nombre || nombre === "0" || esVacante(nombre) ||
      typeof dias !== "number" || !Number.isFinite(dias) || dias < 0 ||
      typeof venta !== "number" || !Number.isFinite(venta) ||
      typeof ventaRx !== "number" || !Number.isFinite(ventaRx)
    ) {
      continue;
    }

    const puesto = persona.puesto;
    let canal;

    if (puesto.includes("POOL")) canal = "POOL";
    else if (puesto.includes("RECUPERADOR")) canal = "REC";
    else if (puesto.includes("PUNTO DE VENTA")) canal = "PDV";
    else if (puesto.includes("EMPRESARIAL")) canal = "EMP";
    else if (puesto.includes("CAMBACEO")) canal = "CAM";
    else continue;

    vistos.add(id);

    const grupo =
      acumulados.get(canal)[dias <= 45 ? "menos45" : "mas45"];

    grupo.promotores += 1;
    grupo.venta += venta;
    grupo.ventaRx += ventaRx;
  }

  const resumir = ({ promotores, venta, ventaRx }) => ({
    promotores,
    productividadVenta: promotores ? venta / promotores : null,
    productividadVentaRx: promotores ? ventaRx / promotores : null,
  });

  return {
    registros: canales.map((canal) => ({
      canal,
      menos45: resumir(acumulados.get(canal).menos45),
      mas45: resumir(acumulados.get(canal).mas45),
    })),
  };
}

// ==================================================
// 👥 CARTERA POR DÍA
// ==================================================
//
// HOJA:
// CARTERA POR DÍA
//
// FILA 2:
// DÍAS 1 - 31
//
// FILAS:
// 3 = VTA CL SALAMANCA
// 4 = RECONEXIONES
// 5 = CORTES
// 6 = SUSPENSIONES
// 7 = CANCELACIONES
//
// ==================================================

function leerCarteraPorDia() {

  try {

    // ==============================================
    // OBTENER EXCEL
    // ==============================================

    const workbook =
      cargarExcel();


    // ==============================================
    // BUSCAR HOJA
    // ==============================================

    const nombreHoja =
      workbook.SheetNames.find(
        (nombre) =>
          String(nombre)
            .trim()
            .toUpperCase() ===
          "CARTERA POR DÍA"
      );


    if (!nombreHoja) {

      throw new Error(
        'No se encontró la hoja "CARTERA POR DÍA"'
      );

    }


    const hoja =
      workbook.Sheets[
        nombreHoja
      ];


    // ==============================================
    // CONVERTIR A FILAS
    // ==============================================

    const datos =
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
        }
      );


    // ==============================================
    // VALIDAR ESTRUCTURA
    // ==============================================

    if (
      datos.length < 7
    ) {

      throw new Error(
        'La hoja "CARTERA POR DÍA" no contiene la estructura esperada'
      );

    }


    // ==============================================
    // FILAS
    // ==============================================

    const FILA_DIAS = 1;

    const FILA_VENTAS = 2;

    const FILA_RECONEXIONES = 3;

    const FILA_CORTES = 4;

    const FILA_SUSPENSIONES = 5;

    const FILA_CANCELACIONES = 6;


    // ==============================================
    // COLUMNAS
    // ==============================================

    // B = día 1
    // C = día 2
    // ...
    // AF = día 31

    const COLUMNA_DIA_1 = 1;


    // ==============================================
    // RESULTADO
    // ==============================================

    const dias = [];


    // ==============================================
    // RECORRER DÍAS
    // ==============================================

    for (
      let dia = 1;
      dia <= 31;
      dia++
    ) {

      const columna =
        COLUMNA_DIA_1 +
        (dia - 1);


      // ============================================
      // VALIDAR DÍA
      // ============================================

      const diaExcel =
        Number(
          datos[
            FILA_DIAS
          ]?.[
            columna
          ]
        );


      if (
        !Number.isFinite(
          diaExcel
        )
      ) {

        continue;

      }


      // ============================================
      // VENTAS
      // ============================================

      let ventas =
        Number(
          datos[
            FILA_VENTAS
          ]?.[
            columna
          ]
        );


      if (
        !Number.isFinite(
          ventas
        )
      ) {

        ventas = 0;

      }


      // ============================================
      // RECONEXIONES
      // ============================================

      let reconexiones =
        Number(
          datos[
            FILA_RECONEXIONES
          ]?.[
            columna
          ]
        );


      if (
        !Number.isFinite(
          reconexiones
        )
      ) {

        reconexiones = 0;

      }


      // ============================================
      // CORTES
      // ============================================

      let cortes =
        Number(
          datos[
            FILA_CORTES
          ]?.[
            columna
          ]
        );


      if (
        !Number.isFinite(
          cortes
        )
      ) {

        cortes = 0;

      }


      // ============================================
      // SUSPENSIONES
      // ============================================

      let suspensiones =
        Number(
          datos[
            FILA_SUSPENSIONES
          ]?.[
            columna
          ]
        );


      if (
        !Number.isFinite(
          suspensiones
        )
      ) {

        suspensiones = 0;

      }


      // ============================================
      // CANCELACIONES
      // ============================================

      let cancelaciones =
        Number(
          datos[
            FILA_CANCELACIONES
          ]?.[
            columna
          ]
        );


      if (
        !Number.isFinite(
          cancelaciones
        )
      ) {

        cancelaciones = 0;

      }


      // ============================================
      // TOTAL MOVIMIENTOS
      // ============================================

      const total =
        ventas +
        reconexiones +
        cortes +
        suspensiones +
        cancelaciones;


      // ============================================
      // GUARDAR
      // ============================================

      dias.push({

        dia:
          diaExcel,

        ventas:
          Math.round(
            ventas
          ),

        reconexiones:
          Math.round(
            reconexiones
          ),

        cortes:
          Math.round(
            cortes
          ),

        suspensiones:
          Math.round(
            suspensiones
          ),

        cancelaciones:
          Math.round(
            cancelaciones
          ),

        total:
          Math.round(
            total
          ),

      });

    }


    // ==============================================
    // LOG
    // ==============================================

    console.log(
      "=========================================="
    );

    console.log(
      "👥 CARTERA POR DÍA"
    );

    console.log(
      "📦 DÍAS:",
      dias.length
    );

    console.log(
      "📊 EJEMPLO DÍA 30:",
      dias.find(
        (registro) =>
          registro.dia === 30
      )
    );

    console.log(
      "=========================================="
    );


    // ==============================================
    // DEVOLVER
    // ==============================================

    return {

      dias,

    };


  } catch (error) {

    console.error(
      "❌ ERROR EN CARTERA POR DÍA:",
      error
    );


    return {

      dias: [],

    };

  }

}


// ==================================================
// 📊 DETALLE DE VENTA MENSUAL POR SUPERVISOR
// ==================================================
//
// Hoja: VENTA DIARIA POR SUPERVISOR
//
// C  = Supervisor
// AK = Ventas acumuladas
// AN = Móvil
// AO = Netflix
// AP = Disney+
// AQ = MAX
// AR = RX
//
// ==================================================

function leerDetalleVentaMensual() {

  try {

    // ================================================
    // CARGAR WORKBOOK
    // ================================================

    const workbook =
      cargarExcel();


    // ================================================
    // LOCALIZAR HOJA
    // ================================================

    const nombreHoja =
      workbook.SheetNames.find(
        (nombre) =>
          String(nombre)
            .trim()
            .toUpperCase() ===
          "VENTA DIARIA POR SUPERVISOR"
      );


    if (!nombreHoja) {

      throw new Error(
        'No se encontró la hoja "VENTA DIARIA POR SUPERVISOR"'
      );

    }


    const hoja =
      workbook.Sheets[
        nombreHoja
      ];


    // ================================================
    // CONVERTIR HOJA A MATRIZ
    // ================================================

    const datos =
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
        }
      );


    // ================================================
    // COLUMNAS
    // ================================================

    // C
    const COLUMNA_SUPERVISOR = 2;

    // AK
    const COLUMNA_VENTAS = 36;

    // AN
    const COLUMNA_MOVIL = 39;

    // AO
    const COLUMNA_NETFLIX = 40;

    // AP
    const COLUMNA_DISNEY = 41;

    // AQ
    const COLUMNA_MAX = 42;

    // AR
    const COLUMNA_RX = 43;


    // ================================================
    // ENCONTRAR EL PRIMER BLOQUE
    // ================================================

    let filaEncabezado =
      -1;


    for (
      let i = 0;
      i < datos.length;
      i++
    ) {

      const fila =
        datos[i];


      const supervisor =
        limpiarTexto(
          fila[
            COLUMNA_SUPERVISOR
          ]
        );


      const encabezadoVentas =
        limpiarTexto(
          fila[
            COLUMNA_VENTAS
          ]
        );


      if (
        supervisor ===
          "VENTAS POR SUPERVISOR" &&
        encabezadoVentas ===
          "TOTAL"
      ) {

        filaEncabezado =
          i;

        break;

      }

    }


    // ================================================
    // VALIDAR ENCABEZADO
    // ================================================

    if (
      filaEncabezado === -1
    ) {

      throw new Error(
        "No se encontró el bloque mensual de supervisores"
      );

    }


    // ================================================
    // RECORRER REGISTROS
    // ================================================

    const registros =
      [];


    for (
      let i =
        filaEncabezado + 1;

      i < datos.length;

      i++
    ) {

      const fila =
        datos[i];


      const supervisor =
        limpiarTexto(
          fila[
            COLUMNA_SUPERVISOR
          ]
        );


      // ==============================================
      // TERMINAR CUANDO EMPIECE EL SIGUIENTE BLOQUE
      // ==============================================

      if (
        supervisor ===
        "VENTAS POR SUPERVISOR"
      ) {

        break;

      }


      // ==============================================
      // IGNORAR FILAS VACÍAS
      // ==============================================

      if (
        !supervisor
      ) {

        continue;

      }


      // ==============================================
      // IGNORAR REGISTROS INVALIDOS
      // ==============================================

      if (
        supervisor === "0" ||
        supervisor === "SUPERVISOR" ||
        supervisor === "TOTAL"
      ) {

        continue;

      }


      // ==============================================
      // VALORES
      // ==============================================

      const ventas =
        Number(
          fila[
            COLUMNA_VENTAS
          ] ?? 0
        );


      const movil =
        Number(
          fila[
            COLUMNA_MOVIL
          ] ?? 0
        );


      const netflix =
        Number(
          fila[
            COLUMNA_NETFLIX
          ] ?? 0
        );


      const disney =
        Number(
          fila[
            COLUMNA_DISNEY
          ] ?? 0
        );


      const max =
        Number(
          fila[
            COLUMNA_MAX
          ] ?? 0
        );


      const rx =
        Number(
          fila[
            COLUMNA_RX
          ] ?? 0
        );


      // ==============================================
      // AGREGAR REGISTRO
      // ==============================================

      registros.push({

        supervisor,

        ventas:
          Number.isFinite(
            ventas
          )
            ? ventas
            : 0,

        rx:
          Number.isFinite(
            rx
          )
            ? rx
            : 0,

        movil:
          Number.isFinite(
            movil
          )
            ? movil
            : 0,

        netflix:
          Number.isFinite(
            netflix
          )
            ? netflix
            : 0,

        disney:
          Number.isFinite(
            disney
          )
            ? disney
            : 0,

        max:
          Number.isFinite(
            max
          )
            ? max
            : 0,

      });

    }


    // ================================================
    // ORDENAR POR VENTAS
    // ================================================

    registros.sort(
      (a, b) =>
        b.ventas -
        a.ventas
    );


    console.log(
      "📊 Detalle venta mensual cargado:",
      registros.length,
      "supervisores"
    );


    return registros;


  } catch (error) {

    console.error(
      "❌ Error al leer detalle de venta mensual:"
    );

    console.error(
      error.message
    );


    throw error;

  }

}


// ==================================================
// 📊 COMPARATIVA VS MISMO DÍA MES ANTERIOR
// ==================================================
//
// MES ACTUAL:
// Hoja: BD ACUMULADO VENTA MES
//
// MES ANTERIOR:
// Hoja: ACUMULADO VENTA MES ANTERIOR
//
// N  = NEGOCIO
// AA = NOMBRE VENDEDOR
// AD = FECHA VENTA
//
// IMPORTANTE:
// El día de corte NO se toma de la fecha del servidor.
// Se toma de la última fecha disponible en la base
// actual para comparar exactamente el mismo avance.
//
// ==================================================

function leerComparativaMesAnterior(
  hojaMesActual,
  hojaMesAnterior
) {

  const datosActual =
    XLSX.utils.sheet_to_json(
      hojaMesActual,
      {
        header: 1,
        defval: "",
      }
    );


  const datosAnterior =
    XLSX.utils.sheet_to_json(
      hojaMesAnterior,
      {
        header: 1,
        defval: "",
      }
    );


  // ==================================================
  // COLUMNAS
  // ==================================================

  const COLUMNA_NEGOCIO = 13;   // N

  const COLUMNA_PROMOTOR = 26;  // AA

  const COLUMNA_FECHA = 29;     // AD


  // ==================================================
  // CONVERTIR FECHA DE EXCEL
  // ==================================================

  function convertirFechaExcel(
    valor
  ) {

    // ================================================
    // SI YA ES DATE
    // ================================================

    if (
      valor instanceof Date &&
      !Number.isNaN(
        valor.getTime()
      )
    ) {

      return {
        anio:
          valor.getFullYear(),

        mes:
          valor.getMonth() + 1,

        dia:
          valor.getDate(),
      };

    }


    // ================================================
    // FECHA NUMÉRICA DE EXCEL
    // ================================================

    const numero =
      Number(
        valor
      );


    if (
      Number.isFinite(
        numero
      ) &&
      numero > 0
    ) {

      const fechaExcel =
        XLSX.SSF.parse_date_code(
          numero
        );


      if (
        fechaExcel
      ) {

        return {

          anio:
            fechaExcel.y,

          mes:
            fechaExcel.m,

          dia:
            fechaExcel.d,

        };

      }

    }


    // ================================================
    // TEXTO
    // ================================================

    const texto =
      String(
        valor ?? ""
      ).trim();


    // DD/MM/YYYY

    let coincidencia =
      texto.match(
        /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/
      );


    if (
      coincidencia
    ) {

      return {

        dia:
          Number(
            coincidencia[1]
          ),

        mes:
          Number(
            coincidencia[2]
          ),

        anio:
          Number(
            coincidencia[3]
          ),

      };

    }


    // YYYY-MM-DD

    coincidencia =
      texto.match(
        /^(\d{4})-(\d{1,2})-(\d{1,2})/
      );


    if (
      coincidencia
    ) {

      return {

        anio:
          Number(
            coincidencia[1]
          ),

        mes:
          Number(
            coincidencia[2]
          ),

        dia:
          Number(
            coincidencia[3]
          ),

      };

    }


    return null;

  }


  // ==================================================
  // OBTENER ÚLTIMO DÍA REAL DE LA BASE ACTUAL
  // ==================================================

  let fechaCorteActual =
    null;


  for (
    let i = 1;
    i < datosActual.length;
    i++
  ) {

    const fila =
      datosActual[i];


    const fecha =
      convertirFechaExcel(
        fila[
          COLUMNA_FECHA
        ]
      );


    if (
      !fecha
    ) {

      continue;

    }


    const valorFecha =
      (
        fecha.anio *
        10000
      ) +
      (
        fecha.mes *
        100
      ) +
      fecha.dia;


    const valorCorte =
      fechaCorteActual
        ? (
            fechaCorteActual.anio *
            10000
          ) +
          (
            fechaCorteActual.mes *
            100
          ) +
          fechaCorteActual.dia
        : 0;


    if (
      valorFecha >
      valorCorte
    ) {

      fechaCorteActual =
        fecha;

    }

  }


  // ==================================================
  // SI NO HAY FECHA ACTUAL
  // ==================================================

  if (
    !fechaCorteActual
  ) {

    console.log(
      "⚠️ No se encontró fecha de corte para comparativa"
    );


    return {
      mapa:
        new Map(),

      fechaCorte:
        null,
    };

  }


  // ==================================================
  // CALCULAR MES ANTERIOR
  // ==================================================

  let anioAnterior =
    fechaCorteActual.anio;


  let mesAnterior =
    fechaCorteActual.mes - 1;


  if (
    mesAnterior === 0
  ) {

    mesAnterior =
      12;

    anioAnterior--;

  }


  const diaCorte =
    fechaCorteActual.dia;


  // ==================================================
  // CONTAR VENTAS DEL MES ANTERIOR
  // HASTA EL MISMO DÍA
  // ==================================================

  const mapa =
    new Map();


  for (
    let i = 1;
    i < datosAnterior.length;
    i++
  ) {

    const fila =
      datosAnterior[i];


    // ================================================
    // SOLO VENTA DE INTERNET
    // ================================================

    const negocio =
      limpiarTexto(
        fila[
          COLUMNA_NEGOCIO
        ]
      );


    if (
      negocio !==
      "INTERNET"
    ) {

      continue;

    }


    // ================================================
    // PROMOTOR
    // ================================================

    const nombre =
      limpiarTexto(
        fila[
          COLUMNA_PROMOTOR
        ]
      );


    if (
      esValorInvalido(
        nombre
      ) ||
      nombre === "0" ||
      nombre ===
        "NOMBRE VENDEDOR"
    ) {

      continue;

    }


    // ================================================
    // FECHA
    // ================================================

    const fecha =
      convertirFechaExcel(
        fila[
          COLUMNA_FECHA
        ]
      );


    if (
      !fecha
    ) {

      continue;

    }


    // ================================================
    // SOLO MES ANTERIOR
    // ================================================

    if (
      fecha.anio !==
        anioAnterior ||
      fecha.mes !==
        mesAnterior
    ) {

      continue;

    }


    // ================================================
    // MISMO DÍA DE CORTE
    // ================================================

    if (
      fecha.dia >
      diaCorte
    ) {

      continue;

    }


    // ================================================
    // ACUMULAR POR PROMOTOR
    // ================================================

    const clave =
      normalizarNombre(
        nombre
      );


    mapa.set(
      clave,
      (
        mapa.get(
          clave
        ) ?? 0
      ) + 1
    );

  }



  // ==================================================
  // LOG
  // ==================================================

  console.log(
    "=========================================="
  );

  console.log(
    "📊 COMPARATIVA VS MES ANTERIOR"
  );

  console.log(
    `📅 Corte actual: ${fechaCorteActual.dia}/${fechaCorteActual.mes}/${fechaCorteActual.anio}`
  );

  console.log(
    `📅 Comparando contra: ${diaCorte}/${mesAnterior}/${anioAnterior}`
  );

  console.log(
    "👥 Promotores encontrados:",
    mapa.size
  );

  console.log(
    "=========================================="
  );


  return {

    mapa,

    fechaCorte:
      fechaCorteActual,

  };

}


// ==================================================
// VENTAS DEL MISMO DÍA DE LA SEMANA ANTERIOR
// ==================================================

function leerResultadoMismoDiaSemanaAnterior(
  hojaMesActual,
  hojaMesAnterior,
  registros = []
) {

  const filasActuales =
    XLSX.utils.sheet_to_json(
      hojaMesActual,
      {
        header: 1,
        defval: "",
      }
    );


  const filasAnteriores =
    XLSX.utils.sheet_to_json(
      hojaMesAnterior,
      {
        header: 1,
        defval: "",
      }
    );


  // ==================================================
  // COLUMNAS DE LA BASE
  // ==================================================

  const COLUMNA_NEGOCIO = 13;    // N
  const COLUMNA_PROMOTOR = 26;   // AA
  const COLUMNA_FECHA = 29;      // AD
  const COLUMNA_SUPERVISOR = 32; // AG


  // ==================================================
  // CONVERTIR FECHAS
  // ==================================================

  function convertirFecha(
    valor
  ) {

    // Fecha de JavaScript.

    if (
      valor instanceof Date &&
      !Number.isNaN(
        valor.getTime()
      )
    ) {

      return {

        anio:
          valor.getFullYear(),

        mes:
          valor.getMonth() + 1,

        dia:
          valor.getDate(),

      };

    }


    // Fecha numérica de Excel.

    const numero =
      Number(
        valor
      );


    if (
      Number.isFinite(
        numero
      ) &&
      numero > 0
    ) {

      const fechaExcel =
        XLSX.SSF.parse_date_code(
          numero
        );


      if (
        fechaExcel
      ) {

        return {

          anio:
            fechaExcel.y,

          mes:
            fechaExcel.m,

          dia:
            fechaExcel.d,

        };

      }

    }


    // Fecha guardada como texto.

    const texto =
      String(
        valor ?? ""
      ).trim();


    // Formato DD/MM/YYYY.

    let coincidencia =
      texto.match(
        /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/
      );


    if (
      coincidencia
    ) {

      return {

        dia:
          Number(
            coincidencia[1]
          ),

        mes:
          Number(
            coincidencia[2]
          ),

        anio:
          Number(
            coincidencia[3]
          ),

      };

    }


    // Formato YYYY-MM-DD.

    coincidencia =
      texto.match(
        /^(\d{4})-(\d{1,2})-(\d{1,2})/
      );


    if (
      coincidencia
    ) {

      return {

        anio:
          Number(
            coincidencia[1]
          ),

        mes:
          Number(
            coincidencia[2]
          ),

        dia:
          Number(
            coincidencia[3]
          ),

      };

    }


    return null;

  }


  // ==================================================
  // OBTENER FECHA ACTUAL EN SALAMANCA
  // ==================================================

  const partesHoy =
    new Intl.DateTimeFormat(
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
    ).formatToParts(
      new Date()
    );


  const obtenerParte =
    (tipo) =>
      Number(
        partesHoy.find(
          (parte) =>
            parte.type === tipo
        )?.value
      );


  const fechaReferencia =
    new Date(
      Date.UTC(
        obtenerParte(
          "year"
        ),

        obtenerParte(
          "month"
        ) - 1,

        obtenerParte(
          "day"
        )
      )
    );


  // Retroceder exactamente siete días.

  fechaReferencia.setUTCDate(
    fechaReferencia.getUTCDate() -
    7
  );


  const fechaObjetivo = {

    anio:
      fechaReferencia.getUTCFullYear(),

    mes:
      fechaReferencia.getUTCMonth() +
      1,

    dia:
      fechaReferencia.getUTCDate(),

  };


  // ==================================================
  // RELACIONAR PROMOTORES CON SU SUPERVISOR
  // ==================================================
  //
  // Se utiliza como respaldo cuando una venta no trae
  // supervisor directamente en la columna AG.
  //
  // ==================================================

  const mapaPromotores =
    new Map();


  for (
    const registro
    of registros
  ) {

    const promotor =
      normalizarNombre(
        registro.nombre
      );


    const supervisor =
      limpiarTexto(
        registro.supervisor
      );


    if (
      promotor &&
      supervisor
    ) {

      mapaPromotores.set(
        promotor,
        supervisor
      );

    }

  }


  // ==================================================
  // UNIR MES ACTUAL Y MES ANTERIOR
  // ==================================================
  //
  // Esto permite que funcione durante los primeros
  // siete días de cada mes.
  //
  // ==================================================

  const filas = [

    ...filasActuales.slice(1),

    ...filasAnteriores.slice(1),

  ];


  const mapaSupervisores =
    new Map();


  // ==================================================
  // CONTAR VENTAS
  // ==================================================

  for (
    const fila
    of filas
  ) {

    // Únicamente ventas de Internet.

    const negocio =
      limpiarTexto(
        fila[
          COLUMNA_NEGOCIO
        ]
      );


    if (
      negocio !== "INTERNET"
    ) {

      continue;

    }


    // Validar fecha.

    const fecha =
      convertirFecha(
        fila[
          COLUMNA_FECHA
        ]
      );


    if (
      !fecha ||
      fecha.anio !==
        fechaObjetivo.anio ||
      fecha.mes !==
        fechaObjetivo.mes ||
      fecha.dia !==
        fechaObjetivo.dia
    ) {

      continue;

    }


    // Obtener supervisor directamente de la venta.

    let supervisor =
      limpiarTexto(
        fila[
          COLUMNA_SUPERVISOR
        ]
      );


    // Si no viene supervisor, buscarlo por promotor.

    if (
      esValorInvalido(
        supervisor
      ) ||
      supervisor === "0" ||
      supervisor === "SUPERVISOR"
    ) {

      const promotor =
        normalizarNombre(
          fila[
            COLUMNA_PROMOTOR
          ]
        );


      supervisor =
        mapaPromotores.get(
          promotor
        ) || "";

    }


    if (
      !supervisor
    ) {

      continue;

    }


    const clave =
      normalizarNombre(
        supervisor
      );


    const registroActual =
      mapaSupervisores.get(
        clave
      ) || {

        supervisor,

        resultado:
          0,

      };


    registroActual.resultado++;


    mapaSupervisores.set(
      clave,
      registroActual
    );

  }


  // ==================================================
  // CONVERTIR RESULTADOS EN LISTA
  // ==================================================

  const supervisores =
    Array.from(
      mapaSupervisores.values()
    ).sort(
      (
        registroA,
        registroB
      ) =>

        registroB.resultado -
          registroA.resultado ||

        registroA.supervisor.localeCompare(
          registroB.supervisor,
          "es"
        )
    );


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


  console.log(
    "=========================================="
  );

  console.log(
    "📅 MISMO DÍA SEMANA ANTERIOR:",
    `${fechaObjetivo.dia}/${fechaObjetivo.mes}/${fechaObjetivo.anio}`
  );

  console.log(
    "📈 VENTAS DEL DÍA:",
    total
  );

  console.log(
    "=========================================="
  );


  return {

    fechaReferencia:
      fechaObjetivo,

    total,

    supervisores,

  };

}

// ==================================================
// 🔄 RECUPERACIÓN VS MISMO DÍA DEL MES ANTERIOR
// ==================================================
//
// MES ACTUAL:
// Hoja: BD ACUMULADO RX MES
//
// MES ANTERIOR:
// Hoja: BD RX MES ANTERIOR
//
// Q = FECHA VENTA
// T = SUPERVISOR
//
// La fecha de corte se obtiene de la última fecha
// disponible en la base actual, no del servidor.
//
// ==================================================

function leerComparativaRecuperacionMesAnteriorLegacy(
  supervisorSolicitado
) {

  const workbook =
    cargarExcel();


  function buscarHoja(
    nombreBuscado
  ) {

    const nombre =
      workbook.SheetNames.find(
        (hoja) =>
          limpiarTexto(
            hoja
          ) ===
          limpiarTexto(
            nombreBuscado
          )
      );


    return nombre
      ? workbook.Sheets[
          nombre
        ]
      : null;

  }


  const hojaActual =
    buscarHoja(
      "BD ACUMULADO RX MES"
    );


  const hojaAnterior =
    buscarHoja(
      "BD RX MES ANTERIOR"
    );


  if (
    !hojaActual ||
    !hojaAnterior
  ) {

    throw new Error(
      "No se encontraron las hojas de Recuperación necesarias para la comparativa"
    );

  }


  const supervisor =
    normalizarNombre(
      supervisorSolicitado
    );


  if (!supervisor) {

    throw new Error(
      "No se recibió el supervisor para la comparativa de Recuperación"
    );

  }


  const datosActual =
    XLSX.utils.sheet_to_json(
      hojaActual,
      {
        header: 1,
        defval: "",
      }
    );


  const datosAnterior =
    XLSX.utils.sheet_to_json(
      hojaAnterior,
      {
        header: 1,
        defval: "",
      }
    );


  const COLUMNA_FECHA = 16;
  const COLUMNA_SUPERVISOR = 19;


  function convertirFecha(
    valor
  ) {

    if (
      valor instanceof Date &&
      !Number.isNaN(
        valor.getTime()
      )
    ) {

      return {
        anio:
          valor.getFullYear(),
        mes:
          valor.getMonth() + 1,
        dia:
          valor.getDate(),
      };

    }


    const numero =
      Number(
        valor
      );


    if (
      Number.isFinite(
        numero
      ) &&
      numero > 0
    ) {

      const fechaExcel =
        XLSX.SSF.parse_date_code(
          numero
        );


      if (fechaExcel) {

        return {
          anio:
            fechaExcel.y,
          mes:
            fechaExcel.m,
          dia:
            fechaExcel.d,
        };

      }

    }


    const texto =
      String(
        valor ?? ""
      ).trim();


    let coincidencia =
      texto.match(
        /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/
      );


    if (coincidencia) {

      return {
        dia:
          Number(
            coincidencia[1]
          ),
        mes:
          Number(
            coincidencia[2]
          ),
        anio:
          Number(
            coincidencia[3]
          ),
      };

    }


    coincidencia =
      texto.match(
        /^(\d{4})-(\d{1,2})-(\d{1,2})/
      );


    if (coincidencia) {

      return {
        anio:
          Number(
            coincidencia[1]
          ),
        mes:
          Number(
            coincidencia[2]
          ),
        dia:
          Number(
            coincidencia[3]
          ),
      };

    }


    return null;

  }


  function valorFecha(
    fecha
  ) {

    return (
      fecha.anio * 10000 +
      fecha.mes * 100 +
      fecha.dia
    );

  }


  let fechaCorte =
    null;


  for (
    let indice = 1;
    indice < datosActual.length;
    indice++
  ) {

    const fecha =
      convertirFecha(
        datosActual[indice][
          COLUMNA_FECHA
        ]
      );


    if (
      fecha &&
      (
        !fechaCorte ||
        valorFecha(
          fecha
        ) >
        valorFecha(
          fechaCorte
        )
      )
    ) {

      fechaCorte =
        fecha;

    }

  }


  if (!fechaCorte) {

    throw new Error(
      "No se encontró una fecha de corte en BD ACUMULADO RX MES"
    );

  }


  let anioAnterior =
    fechaCorte.anio;

  let mesAnterior =
    fechaCorte.mes - 1;


  if (mesAnterior === 0) {

    mesAnterior = 12;
    anioAnterior--;

  }


  const actualPorDia =
    new Map();

  const anteriorPorDia =
    new Map();


  function acumularPorDia({
    datos,
    anio,
    mes,
    mapa,
    limitarAlCorte,
  }) {

    for (
      let indice = 1;
      indice < datos.length;
      indice++
    ) {

      const fila =
        datos[indice];


      if (
        normalizarNombre(
          fila[
            COLUMNA_SUPERVISOR
          ]
        ) !== supervisor
      ) {

        continue;

      }


      const fecha =
        convertirFecha(
          fila[
            COLUMNA_FECHA
          ]
        );


      if (
        !fecha ||
        fecha.anio !== anio ||
        fecha.mes !== mes ||
        (
          limitarAlCorte &&
          fecha.dia > fechaCorte.dia
        )
      ) {

        continue;

      }


      mapa.set(
        fecha.dia,
        (
          mapa.get(
            fecha.dia
          ) || 0
        ) + 1
      );

    }

  }


  acumularPorDia({
    datos:
      datosActual,
    anio:
      fechaCorte.anio,
    mes:
      fechaCorte.mes,
    mapa:
      actualPorDia,
    limitarAlCorte:
      true,
  });


  acumularPorDia({
    datos:
      datosAnterior,
    anio:
      anioAnterior,
    mes:
      mesAnterior,
    mapa:
      anteriorPorDia,
    limitarAlCorte:
      true,
  });


  let acumuladoActual = 0;
  let acumuladoAnterior = 0;


  const detalle =
    [];


  for (
    let dia = 1;
    dia <= fechaCorte.dia;
    dia++
  ) {

    const actual =
      actualPorDia.get(
        dia
      ) || 0;

    const anterior =
      anteriorPorDia.get(
        dia
      ) || 0;


    acumuladoActual +=
      actual;

    acumuladoAnterior +=
      anterior;


    detalle.push({
      dia,
      actual,
      anterior,
      diferenciaDia:
        actual - anterior,
      acumuladoActual,
      acumuladoAnterior,
      diferenciaAcumulada:
        acumuladoActual -
        acumuladoAnterior,
    });

  }


  const diferencia =
    acumuladoActual -
    acumuladoAnterior;


  const variacionPorcentaje =
    acumuladoAnterior > 0
      ? (
          diferencia /
          acumuladoAnterior
        ) * 100
      : null;


  const nombresMeses = [
    "",
    "Enero",
    "Febrero",
    "Marzo",
    "Abril",
    "Mayo",
    "Junio",
    "Julio",
    "Agosto",
    "Septiembre",
    "Octubre",
    "Noviembre",
    "Diciembre",
  ];


  console.log(
    "=========================================="
  );

  console.log(
    "🔄 RECUPERACIÓN VS MES ANTERIOR"
  );

  console.log(
    "👤 Supervisor:",
    supervisor
  );

  console.log(
    `📅 Corte: ${fechaCorte.dia}/${fechaCorte.mes}/${fechaCorte.anio}`
  );

  console.log(
    `📊 Actual: ${acumuladoActual} | Anterior: ${acumuladoAnterior} | Diferencia: ${diferencia}`
  );

  console.log(
    "=========================================="
  );


  return {
    supervisor,
    fechaCorte,
    mesActual: {
      numero:
        fechaCorte.mes,
      anio:
        fechaCorte.anio,
      nombre:
        nombresMeses[
          fechaCorte.mes
        ],
    },
    mesAnterior: {
      numero:
        mesAnterior,
      anio:
        anioAnterior,
      nombre:
        nombresMeses[
          mesAnterior
        ],
    },
    totalActual:
      acumuladoActual,
    totalAnteriorMismoDia:
      acumuladoAnterior,
    diferencia,
    variacionPorcentaje,
    detalle,
  };

}


// ==================================================
// 🔄 RECUPERACIÓN VS MISMO DÍA DEL MES ANTERIOR
// ==================================================

function leerComparativaRecuperacionMesAnterior(
  supervisorSolicitado
) {

  const workbook =
    cargarExcel();


  const buscarHoja =
    (nombreBuscado) => {

      const nombre =
        workbook.SheetNames.find(
          (hoja) =>
            limpiarTexto(hoja) ===
            limpiarTexto(nombreBuscado)
        );


      return nombre
        ? workbook.Sheets[nombre]
        : null;

    };


  const hojaActual =
    buscarHoja(
      "BD ACUMULADO RX MES"
    );


  const hojaAnterior =
    buscarHoja(
      "BD RX MES ANTERIOR"
    );


  const hojaProductividad =
    buscarHoja(
      "PRODUCTIVIDAD"
    );


  if (
    !hojaActual ||
    !hojaAnterior ||
    !hojaProductividad
  ) {

    throw new Error(
      "No se encontraron las hojas necesarias para la comparativa de Recuperación"
    );

  }


  const supervisor =
    normalizarNombre(
      supervisorSolicitado
    );


  if (!supervisor) {

    throw new Error(
      "No se recibió el supervisor para la comparativa de Recuperación"
    );

  }


  const convertirFilas =
    (hoja) =>
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
        }
      );


  // ================================================
  // DETECCIÓN AUTOMÁTICA DE COLUMNAS RX
  // ================================================

  const camposRx = [
    "fechaRx",
    "supervisor",
    "promotor",
    "canal",
  ];


  // ================================================
  // RECUPERACIONES DEL MES ACTUAL
  // ================================================

  const datosActual =
    leerAcumulado(
      hojaActual,
      "BD ACUMULADO RX MES",
      camposRx
    );


  // ================================================
  // RECUPERACIONES DEL MES ANTERIOR
  // ================================================

  const datosAnterior =
    leerAcumulado(
      hojaAnterior,
      "BD RX MES ANTERIOR",
      camposRx
    );


  // ================================================
  // PRODUCTIVIDAD
  // ================================================

  const datosProductividad =
    convertirFilas(
      hojaProductividad
    );

  const convertirFecha =
    (valor) => {

      if (
        valor instanceof Date &&
        !Number.isNaN(
          valor.getTime()
        )
      ) {

        return {

          anio:
            valor.getFullYear(),

          mes:
            valor.getMonth() + 1,

          dia:
            valor.getDate(),

        };

      }


      const numero =
        Number(
          valor
        );


      if (
        Number.isFinite(numero) &&
        numero > 0
      ) {

        const fechaExcel =
          XLSX.SSF.parse_date_code(
            numero
          );


        if (fechaExcel) {

          return {

            anio:
              fechaExcel.y,

            mes:
              fechaExcel.m,

            dia:
              fechaExcel.d,

          };

        }

      }


      const texto =
        String(
          valor ?? ""
        ).trim();


      let coincidencia =
        texto.match(
          /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/
        );


      if (coincidencia) {

        return {

          dia:
            Number(
              coincidencia[1]
            ),

          mes:
            Number(
              coincidencia[2]
            ),

          anio:
            Number(
              coincidencia[3]
            ),

        };

      }


      coincidencia =
        texto.match(
          /^(\d{4})-(\d{1,2})-(\d{1,2})/
        );


      if (coincidencia) {

        return {

          anio:
            Number(
              coincidencia[1]
            ),

          mes:
            Number(
              coincidencia[2]
            ),

          dia:
            Number(
              coincidencia[3]
            ),

        };

      }


      return null;

    };


  const valorFecha =
    (fecha) =>
      fecha.anio * 10000 +
      fecha.mes * 100 +
      fecha.dia;


  // ================================================
  // ÚLTIMA FECHA DISPONIBLE DEL MES ACTUAL
  // ================================================

  let fechaCorte =
    null;


   for (
    let indice = 0;
    indice < datosActual.length;
    indice++
  ) {

    const fecha =
      convertirFecha(
        datosActual[indice].fechaRx
      );


    if (
      fecha &&
      (
        !fechaCorte ||
        valorFecha(fecha) >
        valorFecha(fechaCorte)
      )
    ) {

      fechaCorte =
        fecha;

    }

  }


  if (!fechaCorte) {

    throw new Error(
      "No se encontró una fecha de corte en BD ACUMULADO RX MES"
    );

  }


  // ================================================
  // MES ANTERIOR
  // ================================================

  let anioAnterior =
    fechaCorte.anio;


  let mesAnterior =
    fechaCorte.mes - 1;


  if (mesAnterior === 0) {

    mesAnterior = 12;

    anioAnterior--;

  }


  // ================================================
  // CONTAR RX POR DÍA Y POR INTEGRANTE
  // ================================================

  const contarRegistros =
    (
      datos,
      anio,
      mes
    ) => {

      const porDia =
        new Map();


      const porIntegrante =
        new Map();


           for (
        let indice = 1;
        indice < datos.length;
        indice++
      ) {

        const fila =
          datos[indice];


        if (
          norm          normalizarNombre(
            fila.supervisor
          ) !== supervisor

          continue;

        }


                const fecha =
          convertirFecha(
            fila.fechaRx
          );


        if (
          !fecha ||
          fecha.anio !== anio ||
          fecha.mes !== mes ||
          fecha.dia > fechaCorte.dia
        ) {

          continue;

        }


        porDia.set(

          fecha.dia,

          (
            porDia.get(
              fecha.dia
            ) || 0
          ) + 1

        );


                const nombre =
          limpiarTexto(
            fila.promotor
          );


        const clave =
          normalizarNombre(
            nombre
          );


        if (
          clave &&
          clave !== "0" &&
          clave !==
            "NOMBRE VENDEDOR"
        ) {

          const registro =
            porIntegrante.get(
              clave
            ) || {

              nombre,

              total: 0,

            };


          registro.total++;


          porIntegrante.set(
            clave,
            registro
          );

        }

      }


      return {

        porDia,

        porIntegrante,

      };

    };

  // ================================================
// CONTAR RX POR CANAL
// ================================================

const contarCanales =
  (
    datos,
    anio,
    mes
  ) => {

    const mapaCanales =
      new Map();


    for (
      let indice = 1;
      indice < datos.length;
      indice++
    ) {

      const fila =
        datos[indice];


      const fecha =
        convertirFecha(
          fila[
            COLUMNA_FECHA
          ]
        );


      if (
        !fecha ||
        fecha.anio !== anio ||
        fecha.mes !== mes ||
        fecha.dia > fechaCorte.dia
      ) {

        continue;

      }


      let canal =
        limpiarTexto(
          fila[
            COLUMNA_CANAL
          ]
        );


      if (
        !canal ||
        canal === "0"
      ) {

        canal =
          "Sin Canal";

      }


      const clave =
        normalizarNombre(
          canal
        );


      const registro =
        mapaCanales.get(
          clave
        ) || {

          canal,

          total: 0,

        };


      registro.total++;


      mapaCanales.set(
        clave,
        registro
      );

    }


    return mapaCanales;

  };


  const actual =
    contarRegistros(

      datosActual,

      fechaCorte.anio,

      fechaCorte.mes

    );


  const anterior =
    contarRegistros(

      datosAnterior,

      anioAnterior,

      mesAnterior

    );

  // ================================================
// RX POR CANAL
// ================================================

const canalesActual =
  contarCanales(
    datosActual,
    fechaCorte.anio,
    fechaCorte.mes
  );


const canalesAnterior =
  contarCanales(
    datosAnterior,
    anioAnterior,
    mesAnterior
  );


// ================================================
// UNIR CANALES DE AMBOS MESES
// ================================================

const clavesCanales =
  new Set([
    ...canalesActual.keys(),
    ...canalesAnterior.keys(),
  ]);


// ================================================
// CONSTRUIR COMPARATIVA
// ================================================

const comparativaCanales =
  Array.from(
    clavesCanales
  )

    .map(
      (clave) => {

        const registroActual =
          canalesActual.get(
            clave
          );


        const registroAnterior =
          canalesAnterior.get(
            clave
          );


        const rxActuales =
          registroActual
            ?.total || 0;


        const rxAnteriores =
          registroAnterior
            ?.total || 0;


        const diferencia =
          rxActuales -
          rxAnteriores;


        return {

          canal:
            registroActual
              ?.canal ||
            registroAnterior
              ?.canal ||
            clave,

          actual:
            rxActuales,

          anterior:
            rxAnteriores,

          diferencia,

          variacionPorcentaje:

            rxAnteriores > 0

              ? (
                  diferencia /
                  rxAnteriores
                ) * 100

              : null,

        };

      }
    )

    // Mayor volumen actual primero.
    .sort(
      (
        canalA,
        canalB
      ) =>

        canalB.actual -
          canalA.actual ||

        canalA.canal.localeCompare(
          canalB.canal,
          "es"
        )
    );

  
  // ================================================
  // COMPARATIVA DIARIA ACUMULADA
  // ================================================

  let acumuladoActual = 0;

  let acumuladoAnterior = 0;


  const detalle = [];


  for (
    let dia = 1;
    dia <= fechaCorte.dia;
    dia++
  ) {

    const rxActuales =
      actual.porDia.get(
        dia
      ) || 0;


    const rxAnteriores =
      anterior.porDia.get(
        dia
      ) || 0;


    acumuladoActual +=
      rxActuales;


    acumuladoAnterior +=
      rxAnteriores;


    detalle.push({

      dia,

      actual:
        rxActuales,

      anterior:
        rxAnteriores,

      diferenciaDia:
        rxActuales -
        rxAnteriores,

      acumuladoActual,

      acumuladoAnterior,

      diferenciaAcumulada:
        acumuladoActual -
        acumuladoAnterior,

    });

  }


  // ================================================
  // PLANTILLA ACTUAL DE BENJAMÍN
  // ================================================

  const plantillaActual =
    new Map();


  for (
    const fila of
    datosProductividad
  ) {

    if (
      normalizarNombre(
        fila[0]
      ) !== supervisor
    ) {

      continue;

    }


    const nombre =
      limpiarTexto(
        fila[5]
      );


    const clave =
      normalizarNombre(
        nombre
      );


    if (
      clave &&
      clave !== "0" &&
      clave !== "PROMOTOR" &&
      clave !== "SUPERVISOR"
    ) {

      plantillaActual.set(
        clave,
        nombre
      );

    }

  }


  // ================================================
  // COMPARATIVA POR INTEGRANTE
  // ================================================

  const comparativaIntegrantes =
    Array.from(
      plantillaActual.entries()
    )

      .map(
        (
          [
            clave,
            nombre
          ]
        ) => {

          const rxActuales =
            actual
              .porIntegrante
              .get(clave)
              ?.total || 0;


          const rxAnteriores =
            anterior
              .porIntegrante
              .get(clave)
              ?.total || 0;


          const diferencia =
            rxActuales -
            rxAnteriores;


          return {

            nombre,

            actual:
              rxActuales,

            anterior:
              rxAnteriores,

            diferencia,

            variacionPorcentaje:

              rxAnteriores > 0

                ? (
                    diferencia /
                    rxAnteriores
                  ) * 100

                : null,

          };

        }
      )

      // Mayor déficit primero.

      .sort(
        (
          integranteA,
          integranteB
        ) => {

          if (
            integranteA.diferencia !==
            integranteB.diferencia
          ) {

            return (
              integranteA.diferencia -
              integranteB.diferencia
            );

          }


          return (
            integranteB.actual -
            integranteA.actual
          );

        }
      );


  const totalPlantillaActual =
    comparativaIntegrantes.reduce(

      (
        total,
        integrante
      ) =>
        total +
        integrante.actual,

      0

    );


  const totalPlantillaAnterior =
    comparativaIntegrantes.reduce(

      (
        total,
        integrante
      ) =>
        total +
        integrante.anterior,

      0

    );


  const diferencia =
    acumuladoActual -
    acumuladoAnterior;


  const nombresMeses = [

    "",

    "Enero",

    "Febrero",

    "Marzo",

    "Abril",

    "Mayo",

    "Junio",

    "Julio",

    "Agosto",

    "Septiembre",

    "Octubre",

    "Noviembre",

    "Diciembre",

  ];


  return {

    supervisor,

    fechaCorte,

    mesActual: {

      numero:
        fechaCorte.mes,

      anio:
        fechaCorte.anio,

      nombre:
        nombresMeses[
          fechaCorte.mes
        ],

    },

    mesAnterior: {

      numero:
        mesAnterior,

      anio:
        anioAnterior,

      nombre:
        nombresMeses[
          mesAnterior
        ],

    },

    totalActual:
      acumuladoActual,

    totalAnteriorMismoDia:
      acumuladoAnterior,

    diferencia,

    variacionPorcentaje:

      acumuladoAnterior > 0

        ? (
            diferencia /
            acumuladoAnterior
          ) * 100

        : null,

    comparativaIntegrantes,

    comparativaCanales,

    fueraPlantilla: {

      actual:
        acumuladoActual -
        totalPlantillaActual,

      anterior:
        acumuladoAnterior -
        totalPlantillaAnterior,

    },

  

    detalle,

  };

}



// ==================================================
// FILAS COMPARTIDAS — PANEL RECUPERACION
// ==================================================

function obtenerFilasPanelRecuperacion() {

  if (filasPanelRecuperacionCacheadas) {

    return filasPanelRecuperacionCacheadas;

  }


  const workbook =
    cargarExcel();


  const nombreHoja =
    workbook.SheetNames.find(
      (nombre) =>
        limpiarTexto(nombre) ===
        "PANEL RECUPERACION"
    );


  if (!nombreHoja) {

    throw new Error(
      'No se encontró la hoja "PANEL RECUPERACION"'
    );

  }


  filasPanelRecuperacionCacheadas =
    XLSX.utils.sheet_to_json(
      workbook.Sheets[nombreHoja],
      {
        header: 1,
        defval: "",
      }
    );


  return filasPanelRecuperacionCacheadas;

}

// ==================================================
// GESTIÓN DE ÓRDENES DE COBRANZA
// ==================================================

function leerGestionOdc() {

  const datos =
  obtenerFilasPanelRecuperacion();


  const filaEncabezados =
    datos.findIndex(
      (fila) =>
        limpiarTexto(fila[2]) ===
          "SUCURSAL" &&
        limpiarTexto(fila[3]) ===
          "CON VISITA"
    );


  if (filaEncabezados < 0) {

    throw new Error(
      "No se encontró el bloque GESTIÓN DE ODC"
    );

  }


  const convertirNumero =
    (valor) => {

      const numero =
        Number(
          valor
        );


      return Number.isFinite(
        numero
      )
        ? numero
        : 0;

    };


  const sucursales = [];


  let filaTotal =
    null;


  for (
    let indice =
      filaEncabezados + 1;

    indice <
      datos.length;

    indice++
  ) {

    const fila =
      datos[indice];


    const sucursal =
      String(
        fila[2] ?? ""
      ).trim();


    if (!sucursal) {

      continue;

    }


    const conVisita =
      convertirNumero(
        fila[3]
      );


    const sinVisita =
      convertirNumero(
        fila[4]
      );


    const totalOdc =
      convertirNumero(
        fila[5]
      ) ||
      conVisita +
      sinVisita;


    const registro = {

      sucursal,

      conVisita,

      sinVisita,

      totalOdc,

      porcentajeConVisita:

        totalOdc > 0

          ? (
              conVisita /
              totalOdc
            ) * 100

          : 0,

      porcentajeSinVisita:

        totalOdc > 0

          ? (
              sinVisita /
              totalOdc
            ) * 100

          : 0,

    };


    if (
      limpiarTexto(
        sucursal
      ) === "TOTAL"
    ) {

      filaTotal =
        registro;

      break;

    }


    sucursales.push(
      registro
    );

  }


  if (
    sucursales.length === 0
  ) {

    throw new Error(
      "El bloque GESTIÓN DE ODC no contiene sucursales"
    );

  }


  const resumen =
    filaTotal ||
    sucursales.reduce(

      (
        total,
        sucursal
      ) => ({

        sucursal:
          "TOTAL",

        conVisita:
          total.conVisita +
          sucursal.conVisita,

        sinVisita:
          total.sinVisita +
          sucursal.sinVisita,

        totalOdc:
          total.totalOdc +
          sucursal.totalOdc,

      }),

      {

        conVisita: 0,

        sinVisita: 0,

        totalOdc: 0,

      }

    );


  resumen.porcentajeConVisita =

    resumen.totalOdc > 0

      ? (
          resumen.conVisita /
          resumen.totalOdc
        ) * 100

      : 0;


  resumen.porcentajeSinVisita =

    resumen.totalOdc > 0

      ? (
          resumen.sinVisita /
          resumen.totalOdc
        ) * 100

      : 0;


  return {

    resumen,

    sucursales,

  };

}


// ==================================================
// RECUPERACIÓN CON/SIN ESFUERZO Y CORTES
// ==================================================

function leerRecuperacionYCortes() {

  const datos =
  obtenerFilasPanelRecuperacion();

  // ==================================================
  // COLUMNAS EXACTAS DEL EXCEL
  // ==================================================

  const COLUMNA = {

    sucursal:
      XLSX.utils.decode_col("K"),

    conEsfuerzoActual:
      XLSX.utils.decode_col("L"),

    conEsfuerzoAnterior:
      XLSX.utils.decode_col("M"),

    conEsfuerzoDiferencia:
      XLSX.utils.decode_col("N"),


    sinEsfuerzoActual:
      XLSX.utils.decode_col("O"),

    sinEsfuerzoAnterior:
      XLSX.utils.decode_col("P"),

    sinEsfuerzoDiferencia:
      XLSX.utils.decode_col("Q"),


    porcentajeConEsfuerzoActual:
      XLSX.utils.decode_col("R"),

    porcentajeConEsfuerzoAnterior:
      XLSX.utils.decode_col("S"),

    porcentajeConEsfuerzoDiferencia:
      XLSX.utils.decode_col("T"),


    porcentajeSinEsfuerzoActual:
      XLSX.utils.decode_col("U"),

    porcentajeSinEsfuerzoAnterior:
      XLSX.utils.decode_col("V"),

    porcentajeSinEsfuerzoDiferencia:
      XLSX.utils.decode_col("W"),


    totalActual:
      XLSX.utils.decode_col("X"),

    totalAnterior:
      XLSX.utils.decode_col("Y"),

    totalDiferencia:
      XLSX.utils.decode_col("Z"),


    porcentajeTotalActual:
      XLSX.utils.decode_col("AA"),

    porcentajeTotalAnterior:
      XLSX.utils.decode_col("AB"),

    porcentajeTotalDiferencia:
      XLSX.utils.decode_col("AC"),


    cortesActual:
      XLSX.utils.decode_col("AD"),

    cortesAnterior:
      XLSX.utils.decode_col("AE"),

    cortesDiferencia:
      XLSX.utils.decode_col("AF"),

  };


  // ==================================================
  // LOCALIZAR ENCABEZADOS
  // ==================================================

  const filaEncabezados =
    datos.findIndex(
      (fila) =>
        limpiarTexto(
          fila[COLUMNA.sucursal]
        ) === "SUCURSAL" &&
        limpiarTexto(
          fila[COLUMNA.conEsfuerzoActual]
        ) === "CONESF"
    );


  if (filaEncabezados < 0) {

    throw new Error(
      "No se encontró el bloque de Recuperación y Cortes"
    );

  }


  // ==================================================
  // CONVERTIR NÚMEROS
  // ==================================================

  const numero =
    (valor) => {

      const resultado =
        Number(valor);

      return Number.isFinite(resultado)
        ? resultado
        : 0;

    };


  // Excel almacena 52.63% como 0.5263.
  // Esta función lo convierte a 52.63 para mostrarlo.
  const porcentaje =
    (valor) => {

      const resultado =
        numero(valor);

      return Math.abs(resultado) <= 1
        ? resultado * 100
        : resultado;

    };


  // ==================================================
  // CONVERTIR CADA FILA
  // ==================================================

  const convertirFila =
    (fila) => ({

      sucursal:
        String(
          fila[COLUMNA.sucursal] ?? ""
        ).trim(),


      // ----------------------------------------------
      // CON ESFUERZO
      // L = actual
      // M = mes anterior
      // N = diferencia
      // R = porcentaje actual
      // S = porcentaje anterior
      // T = diferencia porcentual
      // ----------------------------------------------

      conEsfuerzo: {

        actual:
          numero(
            fila[
              COLUMNA.conEsfuerzoActual
            ]
          ),

        anterior:
          numero(
            fila[
              COLUMNA.conEsfuerzoAnterior
            ]
          ),

        diferencia:
          numero(
            fila[
              COLUMNA.conEsfuerzoDiferencia
            ]
          ),

        porcentajeActual:
          porcentaje(
            fila[
              COLUMNA.porcentajeConEsfuerzoActual
            ]
          ),

        porcentajeAnterior:
          porcentaje(
            fila[
              COLUMNA.porcentajeConEsfuerzoAnterior
            ]
          ),

        diferenciaPorcentaje:
          porcentaje(
            fila[
              COLUMNA.porcentajeConEsfuerzoDiferencia
            ]
          ),

      },


      // ----------------------------------------------
      // SIN ESFUERZO
      // O = actual
      // P = mes anterior
      // Q = diferencia
      // U = porcentaje actual
      // V = porcentaje anterior
      // W = diferencia porcentual
      // ----------------------------------------------

      sinEsfuerzo: {

        actual:
          numero(
            fila[
              COLUMNA.sinEsfuerzoActual
            ]
          ),

        anterior:
          numero(
            fila[
              COLUMNA.sinEsfuerzoAnterior
            ]
          ),

        diferencia:
          numero(
            fila[
              COLUMNA.sinEsfuerzoDiferencia
            ]
          ),

        porcentajeActual:
          porcentaje(
            fila[
              COLUMNA.porcentajeSinEsfuerzoActual
            ]
          ),

        porcentajeAnterior:
          porcentaje(
            fila[
              COLUMNA.porcentajeSinEsfuerzoAnterior
            ]
          ),

        diferenciaPorcentaje:
          porcentaje(
            fila[
              COLUMNA.porcentajeSinEsfuerzoDiferencia
            ]
          ),

      },


      // ----------------------------------------------
      // TOTAL DE RECUPERACIONES
      // X  = actual
      // Y  = mes anterior
      // Z  = diferencia
      // AA = porcentaje actual
      // AB = porcentaje anterior
      // AC = diferencia porcentual
      // ----------------------------------------------

      total: {

        actual:
          numero(
            fila[
              COLUMNA.totalActual
            ]
          ),

        anterior:
          numero(
            fila[
              COLUMNA.totalAnterior
            ]
          ),

        diferencia:
          numero(
            fila[
              COLUMNA.totalDiferencia
            ]
          ),

        porcentajeActual:
          porcentaje(
            fila[
              COLUMNA.porcentajeTotalActual
            ]
          ),

        porcentajeAnterior:
          porcentaje(
            fila[
              COLUMNA.porcentajeTotalAnterior
            ]
          ),

        diferenciaPorcentaje:
          porcentaje(
            fila[
              COLUMNA.porcentajeTotalDiferencia
            ]
          ),

      },


      // ----------------------------------------------
      // CORTES
      // AD = actual
      // AE = mes anterior
      // AF = diferencia
      // ----------------------------------------------

      cortes: {

        actual:
          numero(
            fila[
              COLUMNA.cortesActual
            ]
          ),

        anterior:
          numero(
            fila[
              COLUMNA.cortesAnterior
            ]
          ),

        diferencia:
          numero(
            fila[
              COLUMNA.cortesDiferencia
            ]
          ),

      },

    });


  // ==================================================
  // LEER SUCURSALES Y TOTAL
  // ==================================================

  const sucursales = [];

  let resumen =
    null;


  for (
    let indice = filaEncabezados + 1;
    indice < datos.length;
    indice++
  ) {

    const registro =
      convertirFila(
        datos[indice]
      );


    if (!registro.sucursal) {

      continue;

    }


    if (
      limpiarTexto(
        registro.sucursal
      ) === "TOTAL"
    ) {

      resumen =
        registro;

      break;

    }


    sucursales.push(
      registro
    );

  }


  // ==================================================
  // VALIDACIÓN
  // ==================================================

  if (
    !resumen ||
    sucursales.length === 0
  ) {

    throw new Error(
      "El bloque de Recuperación y Cortes está incompleto"
    );

  }


  return {
    resumen,
    sucursales,
  };

}


// ==================================================
// VISITAS POR TIPO DE GESTIÓN
// ==================================================

function leerVisitasPorTipoGestion() {

  const workbook =
    cargarExcel();


  const nombreHoja =
    workbook.SheetNames.find(
      (nombre) =>
        limpiarTexto(nombre) ===
        "SABANA DE RECUPERACION"
    );


  if (!nombreHoja) {

    throw new Error(
      'No se encontró la hoja "SABANA DE RECUPERACION"'
    );

  }


  const datos =
    XLSX.utils.sheet_to_json(
      workbook.Sheets[nombreHoja],
      {
        header: 1,
        defval: "",
        raw: true,
      }
    );


  const filaEncabezados =
    datos.findIndex(
      (fila) => {

        const encabezados =
          fila.map(
            (valor) =>
              normalizarNombre(valor)
          );


        return (
          encabezados.includes("MOTIVOS") &&
          encabezados.includes("NO VISITAS")
        );

      }
    );


  if (filaEncabezados < 0) {

    throw new Error(
      "No se encontraron las columnas MOTIVOS y No. VISITAS"
    );

  }


  const encabezados =
    datos[filaEncabezados].map(
      (valor) =>
        normalizarNombre(valor)
    );


  const columnaMotivo =
    encabezados.indexOf(
      "MOTIVOS"
    );

  const columnaVisitas =
    encabezados.indexOf(
      "NO VISITAS"
    );


  const mapaMotivos =
    new Map();

  let totalSuscriptores = 0;
  let conVisita = 0;
  let sinVisita = 0;


  for (
    let indice = filaEncabezados + 1;
    indice < datos.length;
    indice++
  ) {

    const fila =
      datos[indice];

    const motivo =
      String(
        fila[columnaMotivo] ?? ""
      )
        .trim()
        .replace(/\s+/g, " ") ||
      "Sin motivo registrado";

    const visitasNumero =
      Number(
        fila[columnaVisitas]
      );

    const visitas =
      Number.isFinite(visitasNumero)
        ? Math.max(
            0,
            Math.trunc(
              visitasNumero
            )
          )
        : 0;

    const llave =
      normalizarNombre(
        motivo
      );

    const registroExistente =
      mapaMotivos.get(
        llave
      );


    if (registroExistente) {

      registroExistente.suscriptores += 1;

    } else {

      mapaMotivos.set(
        llave,
        {
          motivo,
          suscriptores: 1,
        }
      );

    }


    if (visitas > 0) {

      conVisita += 1;

    } else {

      sinVisita += 1;

    }


    totalSuscriptores += 1;

  }


  const motivos =
    Array.from(
      mapaMotivos.values()
    )
      .map(
        (registro) => ({
          ...registro,

          porcentaje:
            totalSuscriptores > 0
              ? (
                  registro.suscriptores /
                  totalSuscriptores
                ) * 100
              : 0,
        })
      )
      .sort(
        (registroA, registroB) =>
          registroA.motivo.localeCompare(
            registroB.motivo,
            "es"
          )
      );


  if (motivos.length === 0) {

    throw new Error(
      "La Sábana de Recuperación no contiene motivos de gestión"
    );

  }


  const maximo =
    Math.max(
      ...motivos.map(
        (registro) =>
          registro.suscriptores
      )
    );


  return {
    totalSuscriptores,

    conVisita,

    sinVisita,

    porcentajeConVisita:
      totalSuscriptores > 0
        ? (
            conVisita /
            totalSuscriptores
          ) * 100
        : 0,

    porcentajeSinVisita:
      totalSuscriptores > 0
        ? (
            sinVisita /
            totalSuscriptores
          ) * 100
        : 0,

    maximo,

    motivos,
  };

}

// ==================================================
// ANÁLISIS DE SÁBANA DE RECUPERACIÓN
// ==================================================

function leerAnalisisSabanaRecuperacion() {

  const workbook =
    cargarExcel();


  const nombreHoja =
    workbook.SheetNames.find(
      (nombre) =>
        limpiarTexto(nombre) ===
        "SABANA DE RECUPERACION"
    );


  if (!nombreHoja) {

    throw new Error(
      'No se encontró la hoja "SABANA DE RECUPERACION"'
    );

  }


  const datos =
    XLSX.utils.sheet_to_json(
      workbook.Sheets[nombreHoja],
      {
        header: 1,
        defval: "",
        raw: true,
      }
    );


  // ==================================================
  // LOCALIZAR ENCABEZADOS
  // ==================================================

  const filaEncabezados =
    datos.findIndex(
      (fila) => {

        const encabezados =
          fila.map(
            (valor) =>
              normalizarNombre(valor)
          );


        return (
          encabezados.includes(
            "SUCURSAL"
          ) &&
          encabezados.includes(
            "COLONIA"
          ) &&
          encabezados.includes(
            "NO VISITAS"
          )
        );

      }
    );


  if (filaEncabezados < 0) {

    throw new Error(
      "No se encontraron los encabezados de la Sábana de Recuperación"
    );

  }


  const encabezados =
    datos[filaEncabezados].map(
      (valor) =>
        normalizarNombre(valor)
    );


  // ==================================================
  // UBICAR COLUMNAS
  // ==================================================

  const columnaSucursal =
    encabezados.indexOf(
      "SUCURSAL"
    );

  const columnaColonia =
    encabezados.indexOf(
      "COLONIA"
    );

  const columnaVisitas =
    encabezados.indexOf(
      "NO VISITAS"
    );


  // ==================================================
  // CONTENEDORES
  // ==================================================

  const mapaColonias =
    new Map();

  const sucursales =
    new Set();

  const visitasDisponibles =
    new Set();

  let totalRegistros = 0;


  // ==================================================
  // RECORRER SÁBANA
  // ==================================================

  for (
    let indice = filaEncabezados + 1;
    indice < datos.length;
    indice++
  ) {

    const fila =
      datos[indice];


    const sucursal =
      String(
        fila[columnaSucursal] ?? ""
      )
        .trim()
        .replace(/\s+/g, " ");


    const colonia =
      String(
        fila[columnaColonia] ?? ""
      )
        .trim()
        .replace(/\s+/g, " ");


    const visitasNumero =
      Number(
        fila[columnaVisitas]
      );


    const visitas =
      Number.isFinite(
        visitasNumero
      )
        ? Math.max(
            0,
            Math.trunc(
              visitasNumero
            )
          )
        : 0;


    if (
      !sucursal ||
      !colonia
    ) {

      continue;

    }


    // La llave evita mezclar colonias con el mismo
    // nombre pertenecientes a distintas sucursales.

    const llave =
      `${normalizarNombre(
        sucursal
      )}|${normalizarNombre(
        colonia
      )}`;


    if (
      !mapaColonias.has(
        llave
      )
    ) {

      mapaColonias.set(
        llave,
        {
          sucursal,
          colonia,
          total: 0,
          conVisita: 0,
          sinVisita: 0,
          porVisitas: {},
        }
      );

    }


    const registro =
      mapaColonias.get(
        llave
      );


    // Cada renglón representa una ODC o corte.

    registro.total += 1;


    // Conteo por número exacto de visitas.

    registro.porVisitas[
      visitas
    ] =
      (
        registro.porVisitas[
          visitas
        ] || 0
      ) + 1;


    if (visitas > 0) {

      registro.conVisita += 1;

    } else {

      registro.sinVisita += 1;

    }


    sucursales.add(
      sucursal
    );

    visitasDisponibles.add(
      visitas
    );

    totalRegistros += 1;

  }


  // ==================================================
  // CONVERTIR Y ORDENAR RESULTADOS
  // ==================================================

  const colonias =
    Array.from(
      mapaColonias.values()
    )
      .sort(
        (
          registroA,
          registroB
        ) =>
          registroB.total -
            registroA.total ||
          registroA.colonia.localeCompare(
            registroB.colonia,
            "es"
          )
      );


  if (
    colonias.length === 0
  ) {

    throw new Error(
      "La Sábana de Recuperación no contiene registros válidos"
    );

  }


  // ==================================================
  // RESPUESTA
  // ==================================================

  return {

    totalRegistros,

    sucursales:
      Array.from(
        sucursales
      )
        .sort(
          (
            sucursalA,
            sucursalB
          ) =>
            sucursalA.localeCompare(
              sucursalB,
              "es"
            )
        ),

    visitasDisponibles:
      Array.from(
        visitasDisponibles
      )
        .sort(
          (
            visitaA,
            visitaB
          ) =>
            visitaA -
            visitaB
        ),

    colonias,

  };

}

// ==================================================
// RECUPERACIÓN VS PRESUPUESTO
// ==================================================

function leerRecuperacionVsPresupuesto() {

  const workbook =
    cargarExcel();


  const nombreHoja =
    workbook.SheetNames.find(
      (nombre) =>
        limpiarTexto(nombre) ===
        "PROYECCION"
    );


  if (!nombreHoja) {

    throw new Error(
      'No se encontró la hoja "PROYECCION"'
    );

  }


  const datos =
    XLSX.utils.sheet_to_json(
      workbook.Sheets[nombreHoja],
      {
        header: 1,
        defval: "",
        raw: true,
      }
    );


  const filaSucursales =
    datos.findIndex(
      (fila) =>
        normalizarNombre(fila[14]) ===
          "SALAMANCA CL" &&
        normalizarNombre(fila[15]) ===
          "CD SALAMANCA"
    );


  const buscarFila =
    (etiqueta) =>
      datos.findIndex(
        (fila) =>
          normalizarNombre(fila[13]) ===
          normalizarNombre(etiqueta)
      );


  const filaDiasRestantes =
    buscarFila(
      "DÍAS POR TRANSCURRIR"
    );

  const filaPresupuesto =
    buscarFila(
      "RX CON ESF PPTO"
    );

  const filaActual =
    buscarFila(
      "RX CON ESF HOY"
    );


  if (
    filaSucursales < 0 ||
    filaDiasRestantes < 0 ||
    filaPresupuesto < 0 ||
    filaActual < 0
  ) {

    throw new Error(
      "No se encontró el bloque de presupuesto de Recuperación"
    );

  }


  const numero =
    (valor) => {

      const resultado =
        Number(valor);

      return Number.isFinite(resultado)
        ? resultado
        : 0;

    };


  const diasRestantes =
    Math.max(
      0,
      Math.trunc(
        numero(
          datos[filaDiasRestantes]?.[14]
        )
      )
    );


  const crearRegistro =
    (
      sucursal,
      columna
    ) => {

      const actual =
        numero(
          datos[filaActual]?.[columna]
        );

      const presupuesto =
        numero(
          datos[filaPresupuesto]?.[columna]
        );

      const diferencia =
        actual - presupuesto;

      const faltante =
        Math.max(
          presupuesto - actual,
          0
        );

      const avance =
        presupuesto > 0
          ? (
              actual /
              presupuesto
            ) * 100
          : 0;

      const ritmoNecesario =
        diasRestantes > 0
          ? faltante /
            diasRestantes
          : faltante;

      const metaDiaria =
        Math.ceil(
          ritmoNecesario
        );


      return {
        sucursal,
        actual,
        presupuesto,
        diferencia,
        faltante,
        avance,
        ritmoNecesario,
        metaDiaria,
      };

    };


  const sucursales = [];


  // Columnas P hasta X:
  // cada una representa una sucursal.
  for (
    let columna = 15;
    columna <= 23;
    columna++
  ) {

    const sucursal =
      String(
        datos[filaSucursales]?.[
          columna
        ] ?? ""
      ).trim();


    if (!sucursal) {
      continue;
    }


    sucursales.push(
      crearRegistro(
        sucursal,
        columna
      )
    );

  }


  // Columna O:
  // total del clúster Salamanca.
  const resumen =
    crearRegistro(
      "SALAMANCA CL",
      14
    );


  return {
    diasRestantes,
    resumen,
    sucursales,
  };

}
// ==================================================
// LEER EXCEL COMPLETO
// ==================================================

async function leerExcel() {

  // ==================================================
  // USAR CACHE SI YA FUE CARGADO
  // ==================================================

  if (datosCacheados) {

    console.log(
      "⚡ Usando datos en memoria"
    );

    return datosCacheados;

  }


  try {

    const workbook =
      cargarExcel();


    // ==================================================
    // PRODUCTIVIDAD
    // ==================================================

    const hojaProduccion =
      workbook.Sheets[
        "PRODUCTIVIDAD"
      ];


    const hojaSinVenta =
      workbook.Sheets[
        "BD SIN VENTA"
      ];


    const hojaVentaVsPpto =
  workbook.Sheets[
    "VENTA DIARIA POR SUPERVISOR"
  ];

    // ==================================================
// COMPARATIVA VS MES ANTERIOR
// ==================================================

const nombreHojaMesActual =
  workbook.SheetNames.find(
    (nombre) =>
      String(nombre)
        .trim()
        .toUpperCase() ===
      "BD ACUMULADO VENTA MES"
  );


const nombreHojaMesAnterior =
  workbook.SheetNames.find(
    (nombre) =>
      String(nombre)
        .trim()
        .toUpperCase() ===
      "ACUMULADO VENTA MES ANTERIOR"
  );


const hojaMesActual =
  nombreHojaMesActual
    ? workbook.Sheets[
        nombreHojaMesActual
      ]
    : null;


const hojaMesAnterior =
  nombreHojaMesAnterior
    ? workbook.Sheets[
        nombreHojaMesAnterior
      ]
    : null;


    if (
  !hojaProduccion ||
  !hojaSinVenta ||
  !hojaVentaVsPpto ||
  !hojaMesActual ||
  !hojaMesAnterior
) {

  throw new Error(
    "No se encontraron las hojas necesarias para REGISTROS"
  );

}


    const diasHabiles =
      leerDiasHabiles(
        hojaProduccion
      );

    const comparativaMesAnterior =
  leerComparativaMesAnterior(
    hojaMesActual,
    hojaMesAnterior
  );


        const { supervisores: supervisoresRecuperacion } =
      obtenerEquiposRecuperacion();

    const registros = leerRegistros(
      hojaProduccion,
      hojaSinVenta,
      hojaVentaVsPpto,
      diasHabiles,
      comparativaMesAnterior.mapa
    ).map((registro) => ({
      ...registro,
      equipoRecuperacion: esEquipoRecuperacion(
        registro.supervisor,
        supervisoresRecuperacion
      ),
    }));

    // ==================================================
// RESULTADO DEL MISMO DÍA DE LA SEMANA ANTERIOR
// ==================================================

const resultadoMismoDiaSemanaAnterior =
  leerResultadoMismoDiaSemanaAnterior(
    hojaMesActual,
    hojaMesAnterior,
    registros
  );


    // ==================================================
    // PLAN DE TRABAJO
    // ==================================================

    const HOJA_BD_PLAN_TRABAJO =
      "BD PLAN DE TRABAJO";

    const HOJA_PLAN_TRABAJO =
      "PLAN DE TRABAJO";


    // ==================================================
    // HOJA BD PLAN DE TRABAJO
    // ==================================================

    const hojaBDPlanTrabajo =
      workbook.Sheets[
        HOJA_BD_PLAN_TRABAJO
      ];


    if (
      !hojaBDPlanTrabajo
    ) {

      throw new Error(
        `No se encontró la hoja "${HOJA_BD_PLAN_TRABAJO}"`
      );

    }


    // ==================================================
    // HOJA PLAN DE TRABAJO
    // ==================================================

    const hojaPlanTrabajo =
      workbook.Sheets[
        HOJA_PLAN_TRABAJO
      ];


    if (
      !hojaPlanTrabajo
    ) {

      throw new Error(
        `No se encontró la hoja "${HOJA_PLAN_TRABAJO}"`
      );

    }


    // ==================================================
    // DATOS PLAN DE TRABAJO
    // ==================================================

    const planTrabajo =
      leerPlanTrabajo(
        hojaPlanTrabajo
      );


    // ==================================================
// RESUMEN PLAN DE TRABAJO
// ==================================================

const hojaResumenPlanTrabajo =
  workbook.Sheets[
    "RESUMEN PLAN DE TRABAJO"
  ];


if (
  !hojaResumenPlanTrabajo
) {

  throw new Error(
    'No se encontró la hoja "RESUMEN PLAN DE TRABAJO"'
  );

}


const resumenPlanTrabajo =
  leerResumenPlanTrabajo(
    hojaResumenPlanTrabajo
  );


    // ==================================================
    // PENETRACIÓN
    // ==================================================

    const penetracion =
      leerBDPlanTrabajo(
        hojaBDPlanTrabajo
      );


    // ==================================================
    // LEER PLAN DE TRABAJO
    // ==================================================

    function leerPlanTrabajo(
      hoja
    ) {

      const datos =
        XLSX.utils.sheet_to_json(
          hoja,
          {
            header: 1,
            defval: "",
          }
        );


      const resultado = [];


      // ==================================================
      // COLUMNAS PLAN DE TRABAJO
      // ==================================================

      const COLUMNA_SUPERVISOR = 0;
      const COLUMNA_COLONIA = 4;
      const COLUMNA_POTENCIALES = 9;
      const COLUMNA_ACTIVOS = 10;
      const COLUMNA_PENETRACION = 11;
      const COLUMNA_VENTAS = 51;


      // ==================================================
      // RECORRER FILAS
      // ==================================================

      for (
        let i = 0;
        i < datos.length;
        i++
      ) {

        const fila =
          datos[i];


        // ==================================================
        // SUPERVISOR
        // ==================================================

        const supervisor =
          limpiarTexto(
            fila[
              COLUMNA_SUPERVISOR
            ]
          );


        // ==================================================
        // COLONIA
        // ==================================================

        const colonia =
          limpiarTexto(
            fila[
              COLUMNA_COLONIA
            ]
          );


        // ==================================================
        // FILTROS
        // ==================================================

        if (
          esValorInvalido(
            supervisor
          )
        ) {

          continue;

        }


        if (
          esValorInvalido(
            colonia
          )
        ) {

          continue;

        }


        if (
          supervisor === "SUPERVISOR" ||
          colonia === "COLONIA"
        ) {

          continue;

        }


        if (
          supervisor === "0" ||
          colonia === "0"
        ) {

          continue;

        }


        // ==================================================
        // POTENCIALES
        // ==================================================

        let potenciales =
          Number(
            fila[
              COLUMNA_POTENCIALES
            ]
          );


        if (
          !Number.isFinite(
            potenciales
          )
        ) {

          potenciales = 0;

        }


        potenciales =
          Math.round(
            potenciales
          );


        // ==================================================
        // ACTIVOS INTERNET
        // ==================================================

        let activos =
          Number(
            fila[
              COLUMNA_ACTIVOS
            ]
          );


        if (
          !Number.isFinite(
            activos
          )
        ) {

          activos = 0;

        }


        activos =
          Math.round(
            activos
          );


        // ==================================================
        // PENETRACIÓN
        // ==================================================

        let penetracion =
          Number(
            fila[
              COLUMNA_PENETRACION
            ]
          );


        if (
          !Number.isFinite(
            penetracion
          )
        ) {

          penetracion = 0;

        }


        if (
          penetracion > 0 &&
          penetracion <= 1
        ) {

          penetracion =
            penetracion * 100;

        }


        // ==================================================
        // POR VENDER
        // ==================================================

        const porVender =
          Math.max(
            potenciales -
            activos,
            0
          );


        // ==================================================
        // VENTAS
        // ==================================================

        let ventas =
          Number(
            fila[
              COLUMNA_VENTAS
            ]
          );


        if (
          !Number.isFinite(
            ventas
          )
        ) {

          ventas = 0;

        }


        ventas =
          Math.round(
            ventas
          );


        // ==================================================
        // GUARDAR
        // ==================================================

        resultado.push({

          supervisor,

          colonia,

          potenciales,

          penetracion,

          porVender,

          ventas,

        });

      }


      // ==================================================
      // ELIMINAR DUPLICADOS
      // ==================================================

      const registrosUnicos =
        Array.from(

          new Map(

            resultado.map(
              (registro) => [

                `${registro.supervisor}-${registro.colonia}`,

                registro,

              ]
            )

          ).values()

        );


      console.log(
        "=========================================="
      );

      console.log(
        "🎯 PLAN DE TRABAJO CARGADO:",
        registrosUnicos.length
      );

      console.log(
        "🔎 EJEMPLO RINCONADA:",
        registrosUnicos.find(
          (registro) =>
            registro.colonia ===
            "RINCONADA DE LA PAZ"
        )
      );

      console.log(
        "=========================================="
      );


      return registrosUnicos;

    }


    // ==================================================
    // BD AVANCE SEMANAL
    // ==================================================

    const hojaAvanceSemanal =
      workbook.Sheets[
        "BD AVANCE SEMANAL"
      ];


    if (
      !hojaAvanceSemanal
    ) {

      throw new Error(
        'No se encontró la hoja "BD AVANCE SEMANAL"'
      );

    }


    const avanceSemanal =
      leerAvanceSemanal(
        hojaAvanceSemanal
      );


    // ==================================================
    // RANKING SUPERVISORES
    // ==================================================

    const hojaRankingSupervisores =
      workbook.Sheets[
        "VENTA DIARIA POR SUPERVISOR"
      ];


    if (
      !hojaRankingSupervisores
    ) {

      throw new Error(
        'No se encontró la hoja "VENTA DIARIA POR SUPERVISOR"'
      );

    }


       const rankingSupervisores = leerRankingSupervisores(
      hojaRankingSupervisores,
      supervisoresRecuperacion
    );


    // ==================================================
// 👥 CARTERA POR DÍA
// ==================================================

const carteraPorDia =
  leerCarteraPorDia();

    

    // ==================================================
    // GUARDAR CACHE
    // ==================================================

    datosCacheados = {

      registros,

      resultadoMismoDiaSemanaAnterior,

      planTrabajo,

      resumenPlanTrabajo,

      penetracion,

      avanceSemanal,

      rankingSupervisores,
      
      carteraPorDia,

    };


    return datosCacheados;


  } catch (error) {

    console.error(
      "❌ ERROR AL LEER EXCEL:"
    );

    console.error(
      error
    );

    throw error;

  }

}

// ==================================================
// 🔄 ACTUALIZAR EXCEL Y CACHÉ DESDE SUPABASE
// ==================================================

// Evita descargar varias veces si llegan
// solicitudes simultáneas.
let actualizacionEnCurso = null;


// ==================================================
// VALIDAR EXCEL SIN ABRIRLO COMPLETO EN MEMORIA
// ==================================================

function validarExcelLigero(buffer) {

  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length === 0
  ) {

    throw new Error(
      "No se recibió un archivo Excel"
    );

  }


  // Solo lee las primeras 68 filas de cada hoja.
  // Permite validar el archivo sin crear otro
  // workbook completo dentro de la memoria.

  const workbookValidacion =
    XLSX.read(
      buffer,
      {

        type: "buffer",
        dense: true,
        sheetRows: 68,
        cellHTML: false,
        cellFormula: false,
        cellStyles: false,
        cellNF: false,

      }
    );


  const hojasNecesarias = [

    "PRODUCTIVIDAD",
    "BD SIN VENTA",
    "BD PLAN DE TRABAJO",
    "PLAN DE TRABAJO",
    "BD AVANCE SEMANAL",
    "VENTA DIARIA POR SUPERVISOR",
    "USERS",
    "PLANTILLA",
    "PROYECCION",
    "BD ACUMULADO VENTA MES",
    "ACUMULADO VENTA MES ANTERIOR",
    "BD ACUMULADO RX MES",
    "BD RX MES ANTERIOR",
    "PANEL RECUPERACION",

  ];


  for (
    const nombre
    of hojasNecesarias
  ) {

    const encontrada =
      workbookValidacion
        .SheetNames
        .find(
          (hoja) =>
            hoja
              .trim()
              .toUpperCase() ===
            nombre
        );


    if (
      !encontrada ||
      !workbookValidacion
        .Sheets[encontrada]
        ?.["!ref"]
    ) {

      throw new Error(
        `Falta información en la hoja "${nombre}"`
      );

    }

  }


  const nombreProyeccion =
    workbookValidacion
      .SheetNames
      .find(
        (hoja) =>
          hoja
            .trim()
            .toUpperCase() ===
          "PROYECCION"
      );


  const hojaProyeccion =
    workbookValidacion
      .Sheets[nombreProyeccion];


  // Al recortar la lectura con sheetRows,
  // SheetJS conserva el rango original
  // del Excel dentro de !fullref.

  const referenciaProyeccion =
    hojaProyeccion["!fullref"] ||
    hojaProyeccion["!ref"];


  const rangoProyeccion =
    XLSX.utils.decode_range(
      referenciaProyeccion
    );


  // Fila 68 = índice 67.
  // Columna X = índice 23.

  if (
    rangoProyeccion.e.r < 67 ||
    rangoProyeccion.e.c < 23
  ) {

    throw new Error(
      "La hoja PROYECCION no alcanza el rango N8:X68"
    );

  }

}




function actualizarDatosDesdeSupabase() {

  if (actualizacionEnCurso) {
    return actualizacionEnCurso;
  }

  actualizacionEnCurso = (async () => {

    const supabaseUrl = process.env.SUPABASE_URL;
    const clave = process.env.SUPABASE_SECRET_KEY;

    if (!supabaseUrl || !clave) {
      throw new Error(
        "Supabase no está configurado"
      );
    }

    // Mismo bucket y archivo que utiliza
    // actualmente tu descarga al arrancar.
    const bucket = encodeURIComponent(
      "Nombre: mega-data"
    );

    const archivo = encodeURIComponent(
      "SEGUIMIENTO 2.0.xlsx"
    );

    const url =
      `${supabaseUrl}/storage/v1/object/authenticated/${bucket}/${archivo}?actualizacion=${Date.now()}`;

    // Limitar el tiempo de descarga a 60 segundos.
    const controlador = new AbortController();

    const limite = setTimeout(
      () => controlador.abort(),
      60000
    );

    let buffer;

    // ==============================================
    // DESCARGAR SIN BORRAR LOS DATOS ACTUALES
    // ==============================================

    try {

      const respuesta = await fetch(url, {

        method: "GET",

        signal: controlador.signal,

        headers: {

          apikey: clave,

          Authorization:
            `Bearer ${clave}`,

          "Cache-Control": "no-cache",

        },

      });

      if (!respuesta.ok) {
        throw new Error(
          `Descarga de Excel: HTTP ${respuesta.status}`
        );
      }

      buffer = Buffer.from(
        await respuesta.arrayBuffer()
      );

    } finally {

      clearTimeout(limite);

    }

// ==============================================
// VALIDAR SIN DUPLICAR EL WORKBOOK COMPLETO
// ==============================================

validarExcelLigero(
  buffer
);

    // ==============================================
    // GUARDAR PRIMERO EN UN ARCHIVO TEMPORAL
    // ==============================================

    const temporal =
      `${RUTA_EXCEL_SUPABASE}.${crypto.randomUUID()}.tmp`;

    try {

      fs.writeFileSync(
        temporal,
        buffer
      );

      // Sustituir el archivo cuando terminó
      // de descargarse y abrirse correctamente.
      fs.renameSync(
        temporal,
        RUTA_EXCEL_SUPABASE
      );

    } finally {

      if (fs.existsSync(temporal)) {
        fs.unlinkSync(temporal);
      }

    }

    // ==============================================
    // RENOVAR LAS TRES CACHÉS
    // ==============================================

   // El workbook nuevo se abrirá una sola vez
// en la siguiente consulta, cuando el anterior
// ya no esté referenciado por la caché.

     workbookCacheado = null;

    datosCacheados = null;

    usuariosCacheados = null;
    
    filasPanelRecuperacionCacheadas = null;
    

    return {
      actualizadoEn: new Date().toISOString(),
    };

  })().finally(() => {

    // Permitir la siguiente actualización,
    // tanto si terminó bien como si falló.
    actualizacionEnCurso = null;

  });

  return actualizacionEnCurso;

}


// ==================================================
// 📤 REEMPLAZAR EXCEL DIRECTAMENTE EN SUPABASE
// ==================================================

function validarExcelParaCarga(
  buffer
) {

  validarExcelLigero(
    buffer
  );

}
// ==================================================
// SUBIR Y ACTIVAR EL EXCEL
// ==================================================

function reemplazarExcelEnSupabase(
  buffer
) {

  // ================================================
  // EVITAR DOS OPERACIONES AL MISMO TIEMPO
  // ================================================

  if (actualizacionEnCurso) {

    const error = new Error(
      "Ya existe una actualización en curso"
    );

    error.codigo =
      "ACTUALIZACION_EN_CURSO";

    throw error;

  }


  actualizacionEnCurso =
    (async () => {

      const supabaseUrl =
        process.env.SUPABASE_URL;

      const clave =
        process.env.SUPABASE_SECRET_KEY;


      if (
        !supabaseUrl ||
        !clave
      ) {

        throw new Error(
          "Supabase no está configurado"
        );

      }


      // ============================================
      // VALIDAR ANTES DE REEMPLAZAR
      // ============================================

    validarExcelParaCarga(
                       buffer
                          );


      // ============================================
      // UBICACIÓN EN SUPABASE
      // ============================================

      const bucket =
        encodeURIComponent(
          "Nombre: mega-data"
        );

      const archivo =
        encodeURIComponent(
          "SEGUIMIENTO 2.0.xlsx"
        );

      const url =
        `${supabaseUrl}/storage/v1/object/${bucket}/${archivo}`;


      // ============================================
      // TIEMPO MÁXIMO: 60 SEGUNDOS
      // ============================================

      const controlador =
        new AbortController();

      const limite =
        setTimeout(
          () => controlador.abort(),
          60000
        );


      // ============================================
      // REEMPLAZAR EL ARCHIVO EN SUPABASE
      // ============================================

      try {

        const respuesta =
          await fetch(
            url,
            {

              method: "POST",

              signal:
                controlador.signal,

              headers: {

                apikey:
                  clave,

                Authorization:
                  `Bearer ${clave}`,

                "Content-Type":
                  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",

                // Autoriza el reemplazo del archivo.
                "x-upsert":
                  "true",

              },

              body:
                buffer,

            }
          );


        if (!respuesta.ok) {

          throw new Error(
            `Carga a Supabase: HTTP ${respuesta.status}`
          );

        }

      } finally {

        clearTimeout(
          limite
        );

      }


      // ============================================
      // ACTUALIZAR LA COPIA TEMPORAL DE RENDER
      // ============================================

      const temporal =
        `${RUTA_EXCEL_SUPABASE}.${crypto.randomUUID()}.tmp`;


      try {

        fs.writeFileSync(
          temporal,
          buffer
        );

        fs.renameSync(
          temporal,
          RUTA_EXCEL_SUPABASE
        );

      } finally {

        if (
          fs.existsSync(
            temporal
          )
        ) {

          fs.unlinkSync(
            temporal
          );

        }

      }


      // ============================================
      // RENOVAR TODAS LAS CACHÉS
      // ============================================

     // Liberar la referencia al workbook anterior.
     // El archivo nuevo se abrirá una sola vez
     // cuando llegue la siguiente consulta.

       workbookCacheado =
        null;

      datosCacheados =
        null;

      usuariosCacheados =
        null;


      // ============================================
      // RESULTADO
      // ============================================

      return {

        actualizadoEn:
          new Date().toISOString(),

        tamanoBytes:
          buffer.length,

        hash:
          crypto
            .createHash("sha256")
            .update(buffer)
            .digest("hex"),

      };

    })().finally(() => {

      actualizacionEnCurso =
        null;

    });


  return actualizacionEnCurso;

}


// ==================================================
// PROMOTORES CON CERO VENTAS POR DÍA Y CANAL
// ==================================================

function leerCeroVentasPorCanal() {

  const workbook =
    cargarExcel();


  const buscarHoja =
    (nombreBuscado) => {

      const nombre =
        workbook.SheetNames.find(
          (hoja) =>
            limpiarTexto(hoja) ===
            limpiarTexto(nombreBuscado)
        );


      return nombre
        ? workbook.Sheets[nombre]
        : null;

    };


  const hojaSinVenta =
    buscarHoja(
      "BD SIN VENTA"
    );

  const hojaPlantilla =
    buscarHoja(
      "PLANTILLA"
    );

  const hojaVentas =
    buscarHoja(
      "BD ACUMULADO VENTA MES"
    );


  if (
    !hojaSinVenta ||
    !hojaPlantilla ||
    !hojaVentas
  ) {

    throw new Error(
      "No se encontraron las hojas necesarias para calcular promotores con cero ventas"
    );

  }


  const convertirFilas =
    (hoja) =>
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
        }
      );


  const datosSinVenta =
    convertirFilas(
      hojaSinVenta
    );

  const datosPlantilla =
    convertirFilas(
      hojaPlantilla
    );

  const datosVentas =
    convertirFilas(
      hojaVentas
    );


  // ================================================
  // ÚLTIMA FECHA CARGADA EN LA BASE DE VENTAS
  // AD = FECHA VENTA, ÍNDICE 29
  // ================================================

  const serialFechaCorte =
    datosVentas
      .slice(1)
      .reduce(
        (
          fechaMayor,
          fila
        ) => {

          const fecha =
            Number(
              fila[29]
            );


          return (
            Number.isFinite(fecha) &&
            fecha > fechaMayor
          )
            ? fecha
            : fechaMayor;

        },
        0
      );


  const fechaExcel =
    XLSX.SSF.parse_date_code(
      serialFechaCorte
    );


  if (!fechaExcel) {

    throw new Error(
      "No se encontró una fecha de corte en BD ACUMULADO VENTA MES"
    );

  }


  const fechaCorte = {

    anio:
      fechaExcel.y,

    mes:
      fechaExcel.m,

    dia:
      fechaExcel.d,

  };


  // ================================================
  // VENTAS DIARIAS POR PROMOTOR
  // F = PROMOTOR
  // G = DÍA 1
  // ================================================

  const COLUMNA_PROMOTOR = 5;
  const COLUMNA_DIA_1 = 6;

  const ventasPorPromotor =
    new Map();


  for (
    let indice = 1;
    indice < datosSinVenta.length;
    indice++
  ) {

    const fila =
      datosSinVenta[indice];

    const clave =
      normalizarNombre(
        fila[
          COLUMNA_PROMOTOR
        ]
      );


    if (
      !clave ||
      clave === "0" ||
      clave === "PROMOTOR"
    ) {

      continue;

    }


    ventasPorPromotor.set(
      clave,
      fila
    );

  }


  // ================================================
  // PLANTILLA ACTIVA POR CANAL
  // D = NOMBRE
  // G = PUESTO
  // L = ESTATUS
  // ================================================

  const ordenCanales = [

    "PUNTO DE VENTA",

    "CAMBACEO",

    "CAMBACEO EMPRESARIAL",

  ];


  const plantillaPorCanal =
    new Map(
      ordenCanales.map(
        (canal) => [

          canal,

          new Map(),

        ]
      )
    );


  for (
    let indice = 1;
    indice < datosPlantilla.length;
    indice++
  ) {

    const fila =
      datosPlantilla[indice];

    const nombre =
      limpiarTexto(
        fila[3]
      );

    const clave =
      normalizarNombre(
        nombre
      );

    const puesto =
      limpiarTexto(
        fila[6]
      );

    const estatus =
      limpiarTexto(
        fila[11]
      );


    if (
      !clave ||
      estatus !== "ACTIVO" ||
      !puesto.includes("PROMOTOR") ||
      puesto.includes("SUPERVISOR")
    ) {

      continue;

    }


    let canal =
      "";


    if (
      puesto.includes(
        "PUNTO DE VENTA"
      )
    ) {

      canal =
        "PUNTO DE VENTA";

    } else if (
      puesto.includes(
        "EMPRESARIAL"
      )
    ) {

      canal =
        "CAMBACEO EMPRESARIAL";

    } else if (
      puesto.includes(
        "CAMBACEO"
      )
    ) {

      canal =
        "CAMBACEO";

    }


    if (!canal) {

      continue;

    }


    plantillaPorCanal
      .get(canal)
      .set(
        clave,
        {
          nombre,

          filaVentas:
            ventasPorPromotor.get(
              clave
            ) || null,
        }
      );

  }


  // ================================================
  // CONTAR CEROS POR DÍA
  // ================================================

  const canales =
    ordenCanales.map(
      (canal) => {

        const promotores =
          Array.from(
            plantillaPorCanal
              .get(canal)
              .values()
          );

        const dias =
          [];


        for (
          let dia = 1;
          dia <= fechaCorte.dia;
          dia++
        ) {

          const fecha =
            new Date(
              Date.UTC(
                fechaCorte.anio,
                fechaCorte.mes - 1,
                dia
              )
            );


          // El domingo no cuenta.
          if (
            fecha.getUTCDay() === 0
          ) {

            continue;

          }


          let ceroVentas =
            0;


          for (
            const promotor of
            promotores
          ) {

            const venta =
              Number(
                promotor.filaVentas?.[
                  COLUMNA_DIA_1 +
                  dia -
                  1
                ] ?? 0
              );


            if (
              !Number.isFinite(venta) ||
              venta <= 0
            ) {

              ceroVentas++;

            }

          }


          dias.push({

            dia,

            ceroVentas,

            conVenta:
              promotores.length -
              ceroVentas,

            porcentajeCero:
              promotores.length > 0
                ? (
                    ceroVentas /
                    promotores.length
                  ) * 100
                : 0,

          });

        }


        return {

          canal,

          totalPromotores:
            promotores.length,

          dias,

        };

      }
    );


  return {

    fechaCorte,

    canales,

  };

}


// PROMOTORES CON PRODUCTIVIDAD MENOR A 0.80
async function leerPromotoresProductividadBaja() {
  const { registros = [] } = await leerExcel();
  const hojaPlantilla = cargarExcel().Sheets["PLANTILLA"];

  if (!hojaPlantilla) {
    throw new Error('No se encontró la hoja "PLANTILLA"');
  }

  const filasPlantilla = XLSX.utils.sheet_to_json(hojaPlantilla, {
    header: 1,
    defval: "",
  });

  const canalPorNombre = new Map();

  for (const fila of filasPlantilla.slice(1)) {
    const nombre = limpiarTexto(fila[3]);
    const puesto = normalizarNombre(fila[6]);
    const estado = normalizarNombre(fila[11]);

    if (
      !nombre ||
      nombre === "0" ||
      esVacante(nombre) ||
      estado !== "ACTIVO"
    ) {
      continue;
    }

    let canal;

    if (puesto.includes("PUNTO DE VENTA")) {
      canal = "PDV";
    } else if (puesto.includes("EMPRESARIAL")) {
      canal = "EMP";
    } else if (puesto.includes("CAMBACEO")) {
      canal = "CAM";
    } else {
      continue;
    }

    canalPorNombre.set(normalizarNombre(nombre), canal);
  }

  const resumen = [
    { rango: "cero", etiqueta: "0.00", cantidad: 0 },
    { rango: "rojo", etiqueta: "0.01 a menos de 0.60", cantidad: 0 },
    { rango: "naranja", etiqueta: "0.60 a menos de 0.80", cantidad: 0 },
  ];

  const detalle = [];

  for (const promotor of registros) {
    const nombre = limpiarTexto(promotor.nombre);
    const canal = canalPorNombre.get(normalizarNombre(nombre));
    const productividad = Number(promotor.productividad);

    if (
      !canal ||
      !nombre ||
      esVacante(nombre) ||
      !Number.isFinite(productividad) ||
      productividad < 0 ||
      productividad >= 0.8
    ) {
      continue;
    }

    const rango =
      productividad === 0
        ? "cero"
        : productividad < 0.6
          ? "rojo"
          : "naranja";

    resumen.find((item) => item.rango === rango).cantidad++;

    detalle.push({
      canal,
      nombre,
      supervisor: promotor.supervisor,
      productividad,
      diasSinVenta: Number(promotor.diasSinVenta) || 0,
      rango,
    });
  }

  detalle.sort(
    (a, b) =>
      a.productividad - b.productividad ||
      b.diasSinVenta - a.diasSinVenta ||
      a.nombre.localeCompare(b.nombre, "es")
  );

  return { resumen, detalle };
}

// ==================================================
// DETALLE DIARIO DEL EQUIPO POR SUPERVISOR
// ==================================================
//
// VENTAS DIARIAS:
// Hoja: BD SIN VENTA
// F = Promotor
// G:AK = Días 1 al 31
//
// RECUPERACIONES:
// Hoja: BD ACUMULADO RX MES
// O = Promotor
// Q = Fecha
// T = Supervisor
//
// PRODUCTIVIDAD:
// Hoja: PRODUCTIVIDAD
// F = Promotor
// H = Productividad Venta + RX
// AO = Productividad Venta
//
// ==================================================

async function leerDetalleEquipoDiario(
  supervisorSolicitado
) {

  const supervisorNormalizado =
    normalizarNombre(
      supervisorSolicitado
    );


  if (
    !supervisorNormalizado
  ) {

    throw new Error(
      "No se recibió un supervisor válido"
    );

  }


  // ================================================
  // OBTENER LOS PROMOTORES DEL SUPERVISOR
  // ================================================

  const datosGenerales =
    await leerExcel();


  const integrantes =
    (
      datosGenerales.registros || []
    )
      .filter(
        (registro) =>

          normalizarNombre(
            registro.supervisor
          ) ===
            supervisorNormalizado &&

          registro.nombre &&

          normalizarNombre(
            registro.nombre
          ) !== "0" &&

          !esVacante(
            registro.nombre
          )
      );


  // ================================================
  // CARGAR HOJAS
  // ================================================

  const workbook =
    cargarExcel();


  const buscarHoja =
    (nombreBuscado) => {

      const nombreEncontrado =
        workbook.SheetNames.find(
          (nombreHoja) =>

            limpiarTexto(
              nombreHoja
            ) ===
            limpiarTexto(
              nombreBuscado
            )
        );


      return nombreEncontrado
        ? workbook.Sheets[
            nombreEncontrado
          ]
        : null;

    };


  const hojaSinVenta =
    buscarHoja(
      "BD SIN VENTA"
    );


  const hojaRecuperaciones =
    buscarHoja(
      "BD ACUMULADO RX MES"
    );


  const hojaProductividad =
    buscarHoja(
      "PRODUCTIVIDAD"
    );


  if (
    !hojaSinVenta ||
    !hojaRecuperaciones ||
    !hojaProductividad
  ) {

    throw new Error(
      "No se encontraron las hojas necesarias para consultar el detalle diario"
    );

  }


  const convertirFilas =
    (hoja) =>
      XLSX.utils.sheet_to_json(
        hoja,
        {
          header: 1,
          defval: "",
        }
      );


  const filasSinVenta =
    convertirFilas(
      hojaSinVenta
    );


  const filasRecuperaciones =
    convertirFilas(
      hojaRecuperaciones
    );


  const filasProductividad =
    convertirFilas(
      hojaProductividad
    );


  // ================================================
  // CONVERTIR FECHA DE EXCEL
  // ================================================

  const convertirFecha =
    (valor) => {

      if (
        valor instanceof Date &&
        !Number.isNaN(
          valor.getTime()
        )
      ) {

        return {

          anio:
            valor.getFullYear(),

          mes:
            valor.getMonth() + 1,

          dia:
            valor.getDate(),

        };

      }


      const numero =
        Number(
          valor
        );


      if (
        Number.isFinite(
          numero
        ) &&
        numero > 0
      ) {

        const fechaExcel =
          XLSX.SSF.parse_date_code(
            numero
          );


        if (
          fechaExcel
        ) {

          return {

            anio:
              fechaExcel.y,

            mes:
              fechaExcel.m,

            dia:
              fechaExcel.d,

          };

        }

      }


      const texto =
        String(
          valor ?? ""
        ).trim();


      let coincidencia =
        texto.match(
          /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/
        );


      if (
        coincidencia
      ) {

        return {

          dia:
            Number(
              coincidencia[1]
            ),

          mes:
            Number(
              coincidencia[2]
            ),

          anio:
            Number(
              coincidencia[3]
            ),

        };

      }


      coincidencia =
        texto.match(
          /^(\d{4})-(\d{1,2})-(\d{1,2})/
        );


      if (
        coincidencia
      ) {

        return {

          anio:
            Number(
              coincidencia[1]
            ),

          mes:
            Number(
              coincidencia[2]
            ),

          dia:
            Number(
              coincidencia[3]
            ),

        };

      }


      return null;

    };


  // ================================================
  // FECHA DE CORTE DE LAS RECUPERACIONES
  // ================================================

  const COLUMNA_RX_FECHA = 16;       // Q
  const COLUMNA_RX_PROMOTOR = 14;    // O
  const COLUMNA_RX_SUPERVISOR = 19;  // T


  let fechaCorte =
    null;


  const convertirValorFecha =
    (fecha) =>
      fecha.anio * 10000 +
      fecha.mes * 100 +
      fecha.dia;


  for (
    let indice = 1;
    indice < filasRecuperaciones.length;
    indice++
  ) {

    const fecha =
      convertirFecha(
        filasRecuperaciones[
          indice
        ][
          COLUMNA_RX_FECHA
        ]
      );


    if (
      fecha &&
      (
        !fechaCorte ||
        convertirValorFecha(
          fecha
        ) >
        convertirValorFecha(
          fechaCorte
        )
      )
    ) {

      fechaCorte =
        fecha;

    }

  }


  const fechaActual =
    new Date();


  const anioConsulta =
    fechaCorte?.anio ??
    fechaActual.getFullYear();


  const mesConsulta =
    fechaCorte?.mes ??
    (
      fechaActual.getMonth() + 1
    );


  const ultimoDia =
    new Date(
      anioConsulta,
      mesConsulta,
      0
    ).getDate();


  // ================================================
  // MAPA DE VENTAS DIARIAS
  // ================================================

  const COLUMNA_VENTA_PROMOTOR = 5;  // F
  const COLUMNA_VENTA_DIA_1 = 6;     // G


  const ventasPorPromotor =
    new Map();


  for (
    let indice = 0;
    indice < filasSinVenta.length;
    indice++
  ) {

    const fila =
      filasSinVenta[
        indice
      ];


    const promotor =
      limpiarTexto(
        fila[
          COLUMNA_VENTA_PROMOTOR
        ]
      );


    const clavePromotor =
      normalizarNombre(
        promotor
      );


    if (
      !clavePromotor ||
      clavePromotor === "PROMOTOR" ||
      clavePromotor === "0" ||
      esVacante(
        promotor
      )
    ) {

      continue;

    }


    const dias =
      Array.from(
        {
          length: 31,
        },
        (
          _,
          indiceDia
        ) => {

          const valor =
            Number(
              fila[
                COLUMNA_VENTA_DIA_1 +
                indiceDia
              ]
            );


          return Number.isFinite(
            valor
          )
            ? Math.round(
                valor
              )
            : 0;

        }
      );


    ventasPorPromotor.set(
      clavePromotor,
      dias
    );

  }


  // ================================================
  // MAPA DE RECUPERACIONES DIARIAS
  // ================================================

  const recuperacionesPorPromotor =
    new Map();


  for (
    let indice = 1;
    indice < filasRecuperaciones.length;
    indice++
  ) {

    const fila =
      filasRecuperaciones[
        indice
      ];


    const supervisorFila =
      normalizarNombre(
        fila[
          COLUMNA_RX_SUPERVISOR
        ]
      );


    if (
      supervisorFila !==
      supervisorNormalizado
    ) {

      continue;

    }


    const fecha =
      convertirFecha(
        fila[
          COLUMNA_RX_FECHA
        ]
      );


    if (
      !fecha ||
      fecha.anio !==
        anioConsulta ||
      fecha.mes !==
        mesConsulta ||
      fecha.dia < 1 ||
      fecha.dia > 31
    ) {

      continue;

    }


    const nombrePromotor =
      limpiarTexto(
        fila[
          COLUMNA_RX_PROMOTOR
        ]
      );


    const clavePromotor =
      normalizarNombre(
        nombrePromotor
      );


    if (
      !clavePromotor ||
      clavePromotor === "0" ||
      esVacante(
        nombrePromotor
      )
    ) {

      continue;

    }


    if (
      !recuperacionesPorPromotor.has(
        clavePromotor
      )
    ) {

      recuperacionesPorPromotor.set(
        clavePromotor,
        Array(
          31
        ).fill(
          0
        )
      );

    }


    const dias =
      recuperacionesPorPromotor.get(
        clavePromotor
      );


    dias[
      fecha.dia - 1
    ] += 1;

  }


  // ================================================
  // PRODUCTIVIDADES
  // ================================================

  const COLUMNA_PRODUCTIVIDAD_PROMOTOR = 5;    // F
  const COLUMNA_PRODUCTIVIDAD_VENTA_RX = 7;    // H
  const COLUMNA_PRODUCTIVIDAD_VENTA = 40;      // AO


  const productividadesPorPromotor =
    new Map();


  for (
    let indice = 0;
    indice < filasProductividad.length;
    indice++
  ) {

    const fila =
      filasProductividad[
        indice
      ];


    const nombrePromotor =
      limpiarTexto(
        fila[
          COLUMNA_PRODUCTIVIDAD_PROMOTOR
        ]
      );


    const clavePromotor =
      normalizarNombre(
        nombrePromotor
      );


    if (
      !clavePromotor ||
      clavePromotor === "PROMOTOR" ||
      clavePromotor === "0" ||
      esVacante(
        nombrePromotor
      )
    ) {

      continue;

    }


    const productividadVenta =
      Number(
        fila[
          COLUMNA_PRODUCTIVIDAD_VENTA
        ]
      );


    const productividadVentaRx =
      Number(
        fila[
          COLUMNA_PRODUCTIVIDAD_VENTA_RX
        ]
      );


    productividadesPorPromotor.set(
      clavePromotor,
      {

        productividadVenta:
          Number.isFinite(
            productividadVenta
          )
            ? productividadVenta
            : 0,

        productividadVentaRx:
          Number.isFinite(
            productividadVentaRx
          )
            ? productividadVentaRx
            : 0,

      }
    );

  }


  // ================================================
  // CONSTRUIR RESULTADO FINAL
  // ================================================

  const registros =
    integrantes
      .map(
        (integrante) => {

          const nombre =
            limpiarTexto(
              integrante.nombre
            );


          const clavePromotor =
            normalizarNombre(
              nombre
            );


          const ventas =
            ventasPorPromotor.get(
              clavePromotor
            ) ||
            Array(
              31
            ).fill(
              0
            );


          const recuperaciones =
            recuperacionesPorPromotor.get(
              clavePromotor
            ) ||
            Array(
              31
            ).fill(
              0
            );


          const productividades =
            productividadesPorPromotor.get(
              clavePromotor
            ) || {

              productividadVenta:
                0,

              productividadVentaRx:
                Number(
                  integrante.productividad ||
                  0
                ),

            };


          const dias =
            Array.from(
              {
                length: 31,
              },
              (
                _,
                indiceDia
              ) => ({

                dia:
                  indiceDia + 1,

                venta:
                  ventas[
                    indiceDia
                  ] || 0,

                rx:
                  recuperaciones[
                    indiceDia
                  ] || 0,

              })
            );


          const totalVentas =
            dias.reduce(
              (
                total,
                dia
              ) =>
                total +
                dia.venta,
              0
            );


          const totalRx =
            dias.reduce(
              (
                total,
                dia
              ) =>
                total +
                dia.rx,
              0
            );


          return {

            nombre,

            supervisor:
              integrante.supervisor,

            dias,

            totalVentas,

            totalRx,

            productividadVenta:
              productividades
                .productividadVenta,

            productividadVentaRx:
              productividades
                .productividadVentaRx,

          };

        }
      )
      .sort(
        (
          integranteA,
          integranteB
        ) =>

          integranteB
            .productividadVentaRx -

          integranteA
            .productividadVentaRx ||

          integranteA.nombre
            .localeCompare(
              integranteB.nombre,
              "es"
            )
      );


  return {

    supervisor:
      supervisorSolicitado,

    anio:
      anioConsulta,

    mes:
      mesConsulta,

    ultimoDia,

    fechaCorte,

    registros,

  };

}



// ==================================================
// EXPORTACIONES
// ==================================================

module.exports = {

  obtenerUsuarios,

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

  reemplazarExcelEnSupabase,

  actualizarDatosDesdeSupabase,

  descargarExcelDesdeSupabase,
  
  obtenerEquiposRecuperacion,
  
  esEquipoRecuperacion,
  
  normalizarNombre,

  

};


// ==================================================
// 📊 PROYECCIÓN PARA DIRECCIÓN
// ==================================================
//
// HOJA: PROYECCION
//
// ENCABEZADOS: N8:X8
// INDICADORES: N9:X68
//
// Conserva:
// - Orden de sucursales e indicadores.
// - Celdas vacías y filas separadoras.
// - Ceros, porcentajes y formato numérico del Excel.
//
// ==================================================

function leerProyeccion() {

  // ================================================
  // UTILIZAR LA CARGA ACTUAL DEL EXCEL
  // ================================================

  const workbook = cargarExcel();

  // ================================================
  // LOCALIZAR LA HOJA
  // ================================================

  const nombreHoja = workbook.SheetNames.find(
    (nombre) =>
      String(nombre)
        .trim()
        .toUpperCase() === "PROYECCION"
  );

  if (!nombreHoja) {

    throw new Error(
      'No se encontró la hoja "PROYECCION"'
    );

  }

  const hoja = workbook.Sheets[nombreHoja];

  // ================================================
  // LEER UNA CELDA
  // ================================================

  function leerCelda(fila, columna) {

    // Excel cuenta las filas desde 1.
    // JavaScript cuenta las posiciones desde 0.
    const direccion = XLSX.utils.encode_cell({
      r: fila - 1,
      c: columna,
    });

    // Tu cargarExcel() utiliza dense: true.
    // También admitimos hojas por dirección de celda.
    const celda = Array.isArray(hoja)
      ? hoja[fila - 1]?.[columna]
      : hoja[direccion];

    return {

      direccion,

      // Valor original: conserva también el cero.
      valor: celda?.v ?? null,

      // Texto mostrado por Excel.
      // Si la celda no existe, permanece vacía.
      texto:
        celda == null
          ? ""
          : String(
              celda.w ??
              XLSX.utils.format_cell(celda)
            ),

    };

  }

  // ================================================
  // LEER UNA FILA COMPLETA: COLUMNAS N HASTA X
  // ================================================

  function leerFila(fila) {

    // N corresponde al índice 13.
    // Son 11 columnas, hasta X.
    return Array.from(
      { length: 11 },
      (_, indice) =>
        leerCelda(fila, indice + 13)
    );

  }

  // ================================================
  // ENCABEZADOS: FILA 8
  // ================================================

  const encabezados = leerFila(8);

  // ================================================
  // INDICADORES: FILAS 9 HASTA 68
  // ================================================

  const filas = Array.from(
    { length: 60 },
    (_, indice) => {

      const numero = indice + 9;

      const celdas = leerFila(numero);

      return {

        numero,

        celdas,

        // Una fila vacía se conserva como separación.
        separador: celdas.every(
          (celda) =>
            celda.texto.trim() === ""
        ),

      };

    }
  );

  // ================================================
  // VALIDAR QUE EL RANGO CONTENGA INFORMACIÓN
  // ================================================

  const todasLasFilas = [
    encabezados,
    ...filas.map(
      (fila) => fila.celdas
    ),
  ];

  const rangoVacio = todasLasFilas.every(
    (fila) =>
      fila.every(
        (celda) =>
          celda.texto.trim() === ""
      )
  );

  if (rangoVacio) {

    throw new Error(
      "El rango PROYECCION!N8:X68 está vacío"
    );

  }

  // ================================================
  // ENTREGAR LA TABLA
  // ================================================

  return {
    encabezados,
    filas,
  };

}
