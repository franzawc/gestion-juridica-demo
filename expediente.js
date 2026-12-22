const expedienteFicticio = {
  calendarEventId: "ce8c687caea942f2967e0688148828db",
  ficha: {
    rit: "C-0000-2026",
    tribunal: "Juzgado de Familia de Villa Ejemplo",
    etapa: "Audiencia preparatoria",
    responsable: "Clara Modelo",
  },
  campos: [
    { clave: "monto", etiqueta: "Monto mensual solicitado (CLP)", valor: "240000", tipo: "number", pagina: 1 },
    { clave: "audiencia", etiqueta: "Fecha y hora de audiencia (Chile)", valor: "2027-01-15T09:30", tipo: "datetime-local", pagina: 3 },
    { clave: "notificacion", etiqueta: "Fecha de notificación", valor: "", tipo: "date", pagina: 4 },
  ],
  paginas: [
    {
      titulo: "Demanda de alimentos",
      fecha: "14 de diciembre de 2026",
      parrafos: [
        "Elena Ejemplo solicita que se fije una pensión de alimentos mensual de $240.000 para su hijo. La solicitud se dirige contra Matías Muestra.",
        "La parte demandante informa que ha cubierto gastos de alimentación, transporte y útiles escolares. Acompaña un certificado de nacimiento y una planilla de gastos de noviembre de 2026.",
        "Abogada que suscribe: Clara Modelo.",
      ],
    },
    {
      titulo: "Inventario de antecedentes",
      fecha: "14 de diciembre de 2026",
      parrafos: [
        "Antecedente 1. Certificado de nacimiento simulado. Se incorpora como antecedente del vínculo familiar indicado en la demanda.",
        "Antecedente 2. Planilla de gastos de noviembre de 2026. Registra gastos informados de alimentación, transporte y útiles escolares.",
        "En este expediente de ejemplo queda pendiente revisar el respaldo de las transferencias de diciembre.",
      ],
    },
    {
      titulo: "Resolución que cita a audiencia",
      fecha: "17 de diciembre de 2026",
      parrafos: [
        "En esta causa ficticia se cita a las partes a audiencia preparatoria el 15 de enero de 2027 a las 09:30 horas.",
        "La audiencia se realizará en modalidad presencial en el Juzgado de Familia de Villa Ejemplo.",
        "La fecha indicada corresponde a la de la audiencia. La notificación se registra por separado.",
      ],
    },
    {
      titulo: "Revisión de notificación",
      fecha: "18 de diciembre de 2026",
      parrafos: [
        "En las páginas incorporadas a este expediente ficticio no consta la fecha de notificación de la resolución de 17 de diciembre.",
        "La fecha de notificación queda pendiente de confirmar cuando se incorpore el antecedente correspondiente.",
      ],
    },
  ],
};
