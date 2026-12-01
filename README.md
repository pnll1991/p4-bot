# P4 Bot

Bots persistentes de código abierto: cada bot tiene su propio chat, memoria, documentos Markdown, avatar personalizado, herramientas, salas compartidas y orquestación multi-bot — todo corriendo con tus propias suscripciones de agentes.

> **Fork no oficial.** P4 Bot es un fork no oficial basado en el código fuente de T3 Code
> (`github.com/pingdotgg/t3code`). No está afiliado a T3 Tools, Inc. ni está respaldado ni
> mantenido por ellos. "T3 Code", "T3 Connect" y sus logos son marcas de T3 Tools, Inc.; ver
> [TRADEMARK.md](./TRADEMARK.md).

## Qué incluye P4 Bot

- **Chat limpio para bots:** Interfaz conversacional en múltiples burbujas, cita directa por burbuja, selectores interactivos de preguntas y filas colapsables para coordinación interna entre bots (sin ruido en tu chat principal).
- **Avatares personalizados y auto-cambio:** 12 mascotas integradas + subida de imágenes (`PNG`, `JPG`, `WebP`, `GIF`) con recorte cuadrado y compresión automática. También podés pedirle directamente a un bot que cambie su propio avatar (`t3_bot(action: "update_avatar")`).
- **Docs Markdown por bot:** Base de conocimiento propia por bot (`Docs` en el header del chat y en el editor) para reportes, planes, auditorías y borradores largos (`list_docs`, `read_doc`, `write_doc`, `delete_doc`), manteniendo el chat breve.
- **Salas de Bots (`Rooms`) y mensajería bot-a-bot:** Creá salas compartidas (`#canal`) con varios bots, arrobá `@NombreBot` (o escribí a toda la sala) y dejá que los bots se coordinen entre sí por DM (`message_bot`) o en salas (`list_rooms`, `read_room`, `post_room`) con límites anti-bucle.
- **Creación de bots con handoff:** Pedile a cualquier bot que cree un bot nuevo especializado; lo crea completo, lo suma opcionalmente a una sala y le pasa su primera tarea al instante (`create_bot`).
- **Bot Orquestador (Jefe) y aprobaciones delegadas:** Marcá un bot como **Bot Orquestador** con opción de **Auto-aprobar bots subordinados**, para que los demás bots le rindan cuentas (`request_approval`) y hereden permisos sin frenar por aprobaciones individuales.
- **Orquestación de subagentes en paralelo:** Cuando un pedido o tu respuesta a un selector se divide en 2 o más frentes independientes, los bots lanzan subagentes en paralelo en el mismo turno y sintetizan el resultado en Docs.
- **Check-ins proactivos y auto-seguimiento:** Heartbeats configurables con horario de silencio, supresión silenciosa (`[[NO_ACTION]]`) cuando no hay nada urgente, triggers programados y recordatorios propios (`schedule_followup`, `list_followups`, `cancel_followup`).
- **Skills e integraciones:** Skills reutilizables por bot (`SKILL.md`), servidores MCP HTTP y Composio (compartido o por bot), canales bidireccionales de **Telegram**, webhooks salientes (**Slack**, **Discord**, **JSON**) e integración con **Google Meet**.

## Instalación y despliegue local

```bash
bash fork/deploy.sh
```

Instala el fork como aplicación desktop y servicio en segundo plano (`http://localhost:3790`, con datos aislados en `~/.t3-bots`). Ver [fork/README.md](./fork/README.md) y [docs/user/bots.md](./docs/user/bots.md) para más detalles.

## Sincronización con T3 Code upstream

```bash
bash fork/sync-upstream.sh
```

Rebasa los commits del fork sobre `upstream/main`, regenera rutas, traducciones y presupuesto de contexto, y corre las verificaciones automáticas.

## Desarrollo

Ver [docs/operations/00_development.md](./docs/operations/00_development.md).

## Licencia

MIT para el código fuente; ver [LICENSE](./LICENSE). La nota de copyright original de T3 Tools, Inc. se conserva.
