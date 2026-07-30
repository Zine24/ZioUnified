# Marlin ZiMMU - Instrucciones de uso

## Carpeta a compilar

- Abre y compila:
  - `C:\Users\zinem\Documents\New project\ZioUnified\firmware\Marlin\Marlin.ino`

## Arquitectura que implementa este firmware

Este Marlin ahora queda orientado a esta idea:

- `1` hotend
- `1` extrusor de impresion principal
- `4` feeders remotos controlados por el nodo CNC

El nodo CNC:

- mete o saca filamento de cada feeder
- prepara el color o material

La impresora:

- usa su unico extrusor para jalar ese filamento
- lo empuja al hotend durante la impresion

## Conexion con el nodo CNC

- `TX1` de Mega/RAMPS -> `RX` del nodo CNC
- `RX1` de Mega/RAMPS <- `TX` del nodo CNC
- `GND` compartido
- baud:
  - `250000`

## Sensores termicos requeridos

Este build espera:

- `TEMP_SENSOR_0 1`
- `TEMP_SENSOR_BED 1`

Conecta:

- termistor de hotend en `T0`
- termistor de cama en `TB`

Si no los conectas, Marlin puede bloquear movimientos por errores termicos.

## Cambio de color / material por herramientas

Las herramientas `T0..T3` quedaron mapeadas como feeders remotos:

- `T0` -> Feeder 0
- `T1` -> Feeder 1
- `T2` -> Feeder 2
- `T3` -> Feeder 3

Uso tipico:

```gcode
T0
T1
T2
T3
```

Cada `Tn` ordena al nodo CNC hacer el cambio al feeder correspondiente y espera el `ACK`.

## G-code manual de feeders

Tambien quedaron integrados estos comandos:

- `M953 S<n>`:
  - smart swap al feeder `n`
- `M954`:
  - aborta el movimiento actual del feeder
- `M956 S<n> R<mm> A<mm>`:
  - movimiento directo del feeder
  - `R` retrae
  - `A` avanza
- `M957 S<n> L<mm>`:
  - carga / purga el feeder `n`
- `M958 S<n> U<mm>`:
  - descarga el feeder `n`
- `M960`:
  - reporte de estado ZiMMU + feeder activo

Ejemplos:

```gcode
M953 S2
M956 S2 R20 A0
M956 S2 R0 A50
M957 S3 L120
M958 S1 U150
M960
```

## Menu LCD

Ruta:

- `Custom Commands`
- `MultiFeeder`

Opciones:

- `Select Feeder`
- `Load Filament`
- `Unload Filament`
- `Purge`
- `Smart Swap`

El menu `Select Feeder` selecciona ahora feeders remotos `0..3`.

## Notas practicas

- `EXTRUDERS` ya quedo en `1`
- el menu `MultiFeeder` ya no trata `0..3` como extrusores locales
- `T0..T3` quedaron intuitivos para colores/materiales
- el arbol completo ya incluye G-code de feeders para uso manual

## Flujo recomendado de uso

1. enciende impresora y nodo CNC
2. verifica termistores y estado normal
3. usa `T0..T3` para cambio de feeder durante impresion
4. usa `M957`, `M958`, `M956` para pruebas manuales
5. usa `M960` para revisar estado del nodo
