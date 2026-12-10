import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 4173);

interface Item {
  id: number;
  title: string;
  category: string;
  urgent: boolean;
}

let nextId = 3;
let items: Item[] = [
  { id: 1, title: 'Revisar facturas', category: 'Finanzas', urgent: true },
  { id: 2, title: 'Preparar demo cliente', category: 'Ventas', urgent: false },
];

const APP_HTML = `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TaskFlow - App Real de Pruebas</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; color: #111; }
    .card { border: 1px solid #ddd; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; }
    label { display: block; margin-top: 0.5rem; font-weight: 600; }
    input, select { padding: 0.4rem; margin-top: 0.2rem; width: 100%; box-sizing: border-box; }
    input[type="checkbox"] { width: auto; }
    button { margin-top: 0.7rem; padding: 0.5rem 1rem; cursor: pointer; }
    table { width: 100%; border-collapse: collapse; margin-top: 0.8rem; }
    th, td { border-bottom: 1px solid #eee; text-align: left; padding: 0.5rem; }
    .hidden { display: none; }
    .error { color: #c00; font-weight: 600; }
    .ok { color: #080; font-weight: 600; }
  </style>
</head>
<body>
  <div id="cookie-banner" class="card" style="background:#fffbe6;border-color:#ffe58f;">
    <span>Usamos cookies para mejorar tu experiencia.</span>
    <button id="accept-cookies" type="button" onclick="document.getElementById('cookie-banner').remove()">Aceptar cookies</button>
  </div>

  <h1>TaskFlow Admin</h1>

  <section id="login-section" class="card">
    <h2>Iniciar sesion</h2>
    <label for="email">Email</label>
    <input id="email" type="email" placeholder="tu@empresa.com" />
    <label for="password">Clave</label>
    <input id="password" type="password" placeholder="Minimo 4 caracteres" />
    <button id="login-btn" type="button">Entrar</button>
    <p id="login-error" class="error"></p>
  </section>

  <section id="app-section" class="card hidden">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h2 id="welcome"></h2>
      <button id="logout-btn" type="button">Salir</button>
    </div>

    <h3>Nueva tarea</h3>
    <label for="task-title">Titulo</label>
    <input id="task-title" placeholder="Ej. Enviar reporte" />
    <label for="task-cat">Categoria</label>
    <select id="task-cat">
      <option value="Operaciones">Operaciones</option>
      <option value="Finanzas">Finanzas</option>
      <option value="Ventas">Ventas</option>
    </select>
    <label><input id="task-urgent" type="checkbox" /> Urgente</label>
    <button id="add-btn" type="button">Agregar tarea</button>

    <h3>Listado</h3>
    <table>
      <thead><tr><th>Tarea</th><th>Categoria</th><th>Accion</th></tr></thead>
      <tbody id="items-body"></tbody>
    </table>

    <hr />
    <h3>Sincronizacion en vivo (sensible a latencia de red)</h3>
    <button id="sync-btn" type="button">Sincronizar ahora</button>
    <p id="sync-status"></p>

    <hr />
    <h3>Facturacion y pago embebido</h3>
    <a href="/factura" target="_blank" rel="noopener">Ver factura</a>
    <iframe id="payment-frame" src="/widget" style="width:100%;height:160px;border:1px solid #ccc;margin-top:0.5rem;"></iframe>
  </section>

  <script>
    async function loadItems() {
      const res = await fetch('/api/items');
      const data = await res.json();
      const tbody = document.getElementById('items-body');
      tbody.innerHTML = '';
      for (const item of data.items) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td>' + item.title + (item.urgent ? ' [URGENTE]' : '') + '</td>'
          + '<td>' + item.category + '</td>'
          + '<td><button type="button" data-id="' + item.id + '">Eliminar</button></td>';
        tr.querySelector('button').onclick = async () => {
          if (!confirm('Eliminar tarea?')) return;
          await fetch('/api/items/' + item.id, { method: 'DELETE' });
          await loadItems();
        };
        tbody.appendChild(tr);
      }
    }

    document.getElementById('login-btn').onclick = async () => {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const err = document.getElementById('login-error');
      err.textContent = '';
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        err.textContent = data.error;
        return;
      }
      document.getElementById('login-section').classList.add('hidden');
      document.getElementById('app-section').classList.remove('hidden');
      document.getElementById('welcome').textContent = 'Hola ' + data.email;
      await loadItems();
    };

    document.getElementById('logout-btn').onclick = async () => {
      await fetch('/api/logout', { method: 'POST' });
      document.getElementById('app-section').classList.add('hidden');
      document.getElementById('login-section').classList.remove('hidden');
    };

    document.getElementById('add-btn').onclick = async () => {
      const title = document.getElementById('task-title').value.trim();
      const category = document.getElementById('task-cat').value;
      const urgent = document.getElementById('task-urgent').checked;
      if (!title) return;
      await fetch('/api/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, category, urgent }),
      });
      document.getElementById('task-title').value = '';
      document.getElementById('task-urgent').checked = false;
      await loadItems();
    };

    document.getElementById('sync-btn').onclick = async () => {
      const status = document.getElementById('sync-status');
      status.textContent = 'Sincronizando...';
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          status.textContent = 'Timeout de red';
          status.className = 'error';
        }
      }, 300);
      try {
        const res = await fetch('/api/sync');
        const data = await res.json();
        if (!done) {
          done = true;
          clearTimeout(timer);
          status.textContent = 'Sincronizado: ' + data.status;
          status.className = 'ok';
        }
      } catch {
        if (!done) {
          done = true;
          clearTimeout(timer);
          status.textContent = 'Error de red';
          status.className = 'error';
        }
      }
    };
  </script>
</body>
</html>`;

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url ?? '/';
  const method = req.method ?? 'GET';

  if (method === 'GET' && (url === '/' || url === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(APP_HTML);
    return;
  }

  if (method === 'GET' && url === '/widget') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body>
      <label for="card">Tarjeta</label>
      <input id="card" placeholder="4242" />
      <button type="button" onclick="document.getElementById('paid').textContent='Pago aprobado ' + document.getElementById('card').value">Pagar</button>
      <p id="paid"></p>
    </body></html>`);
    return;
  }

  if (method === 'GET' && url === '/factura') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>Factura #2026-001</title></head><body>
      <h1>Factura #2026-001</h1>
      <p>Estado: Pagada</p>
    </body></html>`);
    return;
  }

  if (method === 'POST' && url === '/api/reset') {
    nextId = 3;
    items = [
      { id: 1, title: 'Revisar facturas', category: 'Finanzas', urgent: true },
      { id: 2, title: 'Preparar demo cliente', category: 'Ventas', urgent: false },
    ];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (method === 'POST' && url === '/api/login') {
    const body = JSON.parse((await readBody(req)) || '{}');
    if (!body.email) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Email obligatorio' }));
      return;
    }
    if (!body.password || body.password.length < 4) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Clave muy corta' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': `session=${encodeURIComponent(body.email)}; Path=/; HttpOnly`,
    });
    res.end(JSON.stringify({ ok: true, email: body.email }));
    return;
  }

  if (method === 'POST' && url === '/api/logout') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': 'session=; Path=/; Max-Age=0',
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (method === 'GET' && url === '/api/items') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ items }));
    return;
  }

  if (method === 'POST' && url === '/api/items') {
    const body = JSON.parse((await readBody(req)) || '{}');
    const item: Item = {
      id: nextId++,
      title: String(body.title ?? ''),
      category: String(body.category ?? 'Operaciones'),
      urgent: Boolean(body.urgent),
    };
    items.push(item);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(item));
    return;
  }

  if (method === 'DELETE' && url.startsWith('/api/items/')) {
    const id = Number(url.split('/').pop());
    items = items.filter((i) => i.id !== id);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (method === 'GET' && url === '/api/sync') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'OK' }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`TaskFlow benchmark server listening on http://127.0.0.1:${PORT}`);
});
