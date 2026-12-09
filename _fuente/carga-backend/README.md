# Backend del portal de carga (Google Apps Script)

La página `/<asociación>/carga/` (p. ej. `asinagri/carga/index.html`) es
estática y se publica con el resto del sitio. Este script es su backend. Cada
empresa adherida a la asociación entra con su propia clave (la clave dice qué
empresa es) y sus archivos quedan en su carpeta, en el Drive de la cuenta que
despliega el script:

    Mi unidad / Asinagri / Etiquetas READER / <Empresa adherida> / archivos + comprobantes

Las carpetas se crean solas. No usa Google Cloud ni cuentas de servicio. Está en
`_fuente/`, así que no se publica en el sitio.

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

## Agregar una empresa adherida

1. En el editor, ejecuta `generarClave` y copia del registro la clave (para la
   empresa) y el valor `clave` (para el código).
2. Agrégala en `ASOCIACIONES.asinagri.empresas` de `Code.gs`, p. ej.
   `acme: { nombre: 'ACME', clave: '…' }`, y vuelve a implementar como se indica
   arriba. La página no cambia.

## Agregar otra asociación

Agrega una entrada en `ASOCIACIONES` (con su `carpeta` y sus `empresas`) y copia
`asinagri/carga/` a `<asociación>/carga/` en el repo. Commit y push.
