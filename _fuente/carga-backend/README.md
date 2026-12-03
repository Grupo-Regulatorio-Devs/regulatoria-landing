# Backend del portal de carga (Google Apps Script)

La página `/<empresa>/carga/` (p. ej. `asinagri/carga/index.html`) es estática
y se publica con el resto del sitio. Este script es su backend: valida la clave
de cada empresa y guarda los PDF en el Drive de la cuenta que lo despliega, en
`Mi unidad / Portal de carga clientes / <Empresa>/`. No usa Google Cloud ni
cuentas de servicio. Está en `_fuente/`, así que no se publica en el sitio.

## Desplegar (una vez)

1. Con la cuenta de Google dueña del Drive, entra a https://script.google.com →
   **Nuevo proyecto**. Ponle nombre "Portal de carga".
2. Pega el contenido de `Code.gs` en el editor (reemplaza todo lo que trae).
3. Ve a **Configuración del proyecto (engranaje) → Mostrar el archivo de manifiesto
   "appsscript.json"** y pega el contenido de `appsscript.json`.
4. En el editor, elige la función `autorizar` y presiona **Ejecutar**. Acepta los
   permisos (Configuración avanzada → Ir a Portal de carga). Esto crea las carpetas
   y muestra sus enlaces en el registro.
5. **Implementar → Nueva implementación → Aplicación web**.
   Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**. Implementar.
6. Copia la URL que termina en `/exec` y pégala en `CONFIG.endpoint` de cada
   página `/<empresa>/carga/index.html`. Commit y push a `main`.

## Cambiar el código después

Pega el nuevo `Code.gs` y luego **Implementar → Gestionar implementaciones →
editar (lápiz) → Versión: Nueva versión → Implementar**. Así la URL `/exec` no
cambia. ("Nueva implementación" crearía otra URL.)

## Agregar una empresa

1. En el editor, ejecuta `generarClave` y copia del registro la clave (para el
   cliente) y el valor `clave` (para el código).
2. Agrega la entrada en `EMPRESAS` de `Code.gs` y vuelve a implementar como se
   indica arriba.
3. Copia `asinagri/carga/` a `<empresa>/carga/` en el repo (la clave de la URL
   debe ser igual a la clave en `EMPRESAS`). Commit y push.
