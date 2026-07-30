# ZiMMU CNC Node - Instrucciones de uso

## Carpeta a compilar

Compila desde una de estas entradas:

- Arduino IDE:
  - `C:\Users\zinem\Documents\New project\ZioUnified\firmware\ZiMMU_CNC_Node\ZiMMU_Node\ZiMMU_Node.ino`
- PlatformIO:
  - `C:\Users\zinem\Documents\New project\ZioUnified\firmware\ZiMMU_CNC_Node\platformio.ini`

## Rol de este firmware

Este firmware corre en el `Uno + CNC Shield`.

Su trabajo es:

- mover los motores de feeders
- recibir comandos por UART desde Marlin
- cambiar al feeder correcto
- hacer retract / advance para carga y descarga

No controla:

- hotend
- cama
- ejes X/Y/Z
- extrusor principal de impresion

## Mapeo actual de feeders

- `Feeder 0` -> `STEP 2`, `DIR 5`
- `Feeder 1` -> `STEP 3`, `DIR 6`
- `Feeder 2` -> `STEP 4`, `DIR 7`
- `Feeder 3` -> `STEP 12`, `DIR 11`
- `ENABLE` comun -> `8`

## Conexion con Marlin

- `RX` del nodo <- `TX1` del Mega/RAMPS
- `TX` del nodo -> `RX1` del Mega/RAMPS
- `GND` compartido
- `250000 baud`

## Comandos que entiende el nodo

- `CMD_SWAP`
- `CMD_MOVE`
- `CMD_STATUS`
- `CMD_ABORT`
- `CMD_SET_CONFIG`

## Comportamiento actual

- solo un feeder activo por vez
- hace retract y luego advance
- reporta `ACK`, error y estado
- no es mezcla simultanea

## Ajustes de movimiento actuales

En el firmware:

- `setMaxSpeed(500)`
- `setAcceleration(120)`

Estos valores son conservadores. Si el feeder resulta muy lento o se queda sin fuerza, hay que ajustar junto con:

- Vref
- microstepping
- steps/mm reales
- mecanica del feeder

## Relacion con Marlin

En el Marlin unificado:

- `T0..T3` seleccionan feeders remotos
- `M953`, `M956`, `M957`, `M958`, `M960` controlan el nodo manualmente

## Flujo normal del sistema

1. Marlin decide color o material.
2. Marlin ordena al nodo cambiar al feeder correcto.
3. El feeder remoto mete o saca filamento.
4. El extrusor principal de la impresora jala ese filamento.
5. El hotend funde y deposita.
