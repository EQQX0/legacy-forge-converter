/* The converter page. Part of the Legacy Forge converter, GPLv3, see LICENSE.txt. */
(() => {
  const { lce: L, lcezip: Z } = globalThis.PSE, $ = id => document.getElementById(id);
  const HOW = {
    ps4: ['On your PS4, make a new world, save it and copy it to a USB stick.', 'Decrypt it with the HTOS bot, the same way you got your own save.', 'Replace GAMEDATA and THUMB in the folder ending in .0 with the ones from your download.', 'Delete the GAMEDATA_ files in the folder ending in .1 and put in the ones from your download.', 'Have the bot encrypt it again, then copy it back to the PS4.'],
    switch: ['You need a Switch that can run homebrew and JKSV.', 'Make a new world in Minecraft and back up that save with JKSV.', 'Replace its .dat, .ext and .sub with the ones from your download, keeping the file names the save already uses.', 'Restore the save with JKSV.'],
    wiiu: ['You need a Wii U that can run homebrew and SaveMii.', 'Make a new world in Minecraft and back up that save with SaveMii.', 'Replace the world file and its .ext with the two from your download, keeping the file names the save already uses.', 'Restore the save with SaveMii.'],
    vita: ['You need a Vita that can run homebrew and VitaShell.', 'Make a new world in Minecraft and open its decrypted save folder in VitaShell.', 'Replace GAMEDATA.bin and THUMBDATA.bin with the ones from your download.', 'Close VitaShell and start Minecraft.'],
    rpcs3: ['Unzip the download. You get one folder.', 'In RPCS3, choose File, then Open Data Directory.', 'Put the folder in dev_hdd0 > home > 00000001 > savedata.', 'Start Minecraft in RPCS3 and load the world. A real PS3 also needs the save re-signed.'],
  };
  let world = null, url = null, busy = false;
  const n = (x, one, many) => `${x.toLocaleString('en')} ${x === 1 ? one : many}`;
  const target = () => document.querySelector('input[name=target]:checked').value;
  const li = t => Object.assign(document.createElement('li'), { textContent: t });

  $('targets').append(...Object.entries(L.consoles).map(([id, c]) => {
    const label = document.createElement('label'), radio = document.createElement('input');
    label.className = 'pick';
    Object.assign(radio, { type: 'radio', name: 'target', value: id, onchange: describe });
    label.append(radio, c.label);
    return label;
  }));

  function describe() {
    $('step3').hidden = true; $('error').textContent = '';
    const to = target(), con = L.consoles[to];
    const outside = con.split ? 0 : world.chunks.filter(c => c.x < -27 || c.x > 26 || c.z < -27 || c.z > 26).length;
    const mobs = world.entities.reduce((s, e) => s + e.list.length, 0);
    const lines = [`Blocks, chests and signs: ${n(world.chunks.length - outside, 'chunk', 'chunks')}.`, `Mobs, villagers and dropped items: ${mobs.toLocaleString('en')}.`, 'Map pictures and world settings.'];
    if (outside) lines.push(`Left out: ${n(outside, 'chunk', 'chunks')} far from the middle. ${con.label} worlds are 864 blocks wide at most.`);
    if (to !== world.console) lines.push('Left out: player inventories and positions. They belong to accounts on the old console.');
    if (world.unreadable) lines.push(`Left out: ${n(world.unreadable, 'chunk', 'chunks')} that could not be read.`);
    $('keeps').replaceChildren(...lines.map(li));
    $('go').textContent = 'Convert to ' + con.label;
  }

  async function open(list) {
    if (busy || !list.length) return;
    const status = $('status');
    status.className = '';
    if (list.length > 1) { status.className = 'bad'; status.textContent = 'Pick one .zip with the whole save in it.'; return; }
    busy = true; world = null; $('step2').hidden = $('step3').hidden = true;
    status.textContent = 'Reading your world. A big one takes a few seconds...';
    try {
      world = await L.read(await Z.read(new Uint8Array(await list[0].arrayBuffer())));
      status.textContent = `Found a ${L.consoles[world.console].label} world with ${n(world.chunks.length, 'chunk', 'chunks')}.`;
      const first = [...document.querySelectorAll('input[name=target]')].find(r => r.value !== world.console);
      first.checked = true;
      describe();
      $('step2').hidden = false;
    } catch (e) { status.className = 'bad'; status.textContent = e.message; }
    busy = false;
  }

  $('file').onchange = e => { open([...e.target.files]); e.target.value = ''; };
  const drop = $('drop');
  addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over'); });
  addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); open([...e.dataTransfer.files]); });

  $('go').onclick = async () => {
    if (busy) return;
    busy = true;
    const to = target(), bar = $('bar'), lock = on => { $('go').disabled = $('file').disabled = $('targets').disabled = on; };
    lock(true); bar.hidden = false; bar.value = 0; $('error').textContent = ''; $('step3').hidden = true;
    try {
      const name = $('name').value.trim() || 'Converted world';
      const out = await L.write({ ...world, name }, to, p => { bar.value = p; });
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([Z.make(out.files)], { type: 'application/zip' }));
      Object.assign($('save'), { href: url, download: `${name.replace(/[\\/:*?"<>|]+/g, ' ')} (${to}).zip` });
      $('how').replaceChildren(...HOW[to].map(li));
      $('step3').hidden = false;
      $('step3').scrollIntoView({ block: 'nearest' });
    } catch (e) { $('error').textContent = e.message; }
    lock(false); bar.hidden = true; busy = false;
  };
})();
