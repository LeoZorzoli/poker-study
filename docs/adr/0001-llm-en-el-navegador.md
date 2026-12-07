# ADR 0001 — El LLM corre en el navegador (WebLLM)

- **Estado:** aceptada
- **Fecha:** 2026-12-07

## Contexto
Queremos un coach con IA gratis para los usuarios finales y sin costo de inferencia para el proyecto. Las opciones evaluadas:

| Opción | Costo para el proyecto | Privacidad | Límites | Calidad |
|---|---|---|---|---|
| API paga (Claude) | Por token, crece con los usuarios | El historial viaja al proveedor | Los de la cuenta | Alta |
| Capas gratuitas de APIs (Gemini, Groq, OpenRouter) | $0 | Algunas usan los datos para entrenar | Compartidos entre todos los usuarios; cambian seguido | Media/alta |
| Que el usuario traiga su key | $0 | Depende del proveedor | Por usuario | Variable; mucha fricción |
| Servidor propio con modelo abierto | GPU dedicada, cara con poco volumen | Buena | Los del servidor | Media |
| **LLM en el navegador (WebLLM + WebGPU)** | **$0** | **El historial nunca sale del equipo** | **Ninguno** | **Media/baja** (modelos de 1–8B) |

## Decisión
El coach usa **WebLLM** en un Web Worker, con modelos abiertos cuantizados que se descargan una vez y quedan en caché del navegador.

## Consecuencias
- ✅ Costo de inferencia cero, sin importar la cantidad de usuarios.
- ✅ La privacidad es un argumento de venta: "tus manos no salen de tu PC".
- ✅ No necesita backend para funcionar.
- ⚠️ Primera descarga pesada (cientos de MB a varios GB): hay que mostrar el progreso y permitir elegir un modelo chico.
- ⚠️ Requiere WebGPU. Sin WebGPU se usan plantillas (ver ADR 0002).
- ⚠️ Los modelos chicos razonan poco. Se compensa con ADR 0002: el modelo explica resultados, no los calcula.
- 🔁 La interfaz del proveedor de LLM es intercambiable, para poder sumar Claude como opción paga en el futuro.
