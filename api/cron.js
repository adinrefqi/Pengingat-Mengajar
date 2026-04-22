const { createClient } = require('@supabase/supabase-js');

export default async function handler(req, res) {
  // Hanya izinkan request dari Vercel Cron (opsional, bisa ditambahkan auth header)
  
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const fonnteApiKey = process.env.FONNTE_API_KEY;

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !fonnteApiKey) {
    return res.status(500).json({ error: 'Missing environment variables' });
  }

  // Waktu saat ini di WIB (UTC+7)
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
  const todayStr = now.toISOString().split('T')[0]; // YYYY-MM-DD
  
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const currentDayName = days[now.getDay()];

  // Target waktu: sekarang + 15 menit
  const targetTime = new Date(now.getTime() + 15 * 60000);
  const targetTimeStr = `${String(targetTime.getHours()).padStart(2, '0')}:${String(targetTime.getMinutes()).padStart(2, '0')}`;

  console.log(`Checking schedules for Day: ${currentDayName}, Time: ${targetTimeStr}`);

  // Ambil jadwal yang cocok
  const { data: schedules, error } = await supabase
    .from('schedules')
    .select('*')
    .eq('day', currentDayName)
    .eq('timeStart', targetTimeStr);

  if (error) {
    console.error('Supabase Error:', error);
    return res.status(500).json({ error: error.message });
  }

  const results = [];

  for (const sched of schedules) {
    // Lewati jika sudah dinotifikasi hari ini
    if (sched.last_notified === todayStr) {
      console.log(`Skipping ${sched.name} (Already notified today)`);
      continue;
    }

    const message = `*Pengingat Mengajar*\n\nYth. ${sched.name},\nmemiliki jadwal mengajar pada:\n\nHari           : ${sched.day}\nTanggal        : ${now.toLocaleDateString('id-ID', {day: 'numeric', month: 'long', year: 'numeric'})}\nMapel          : ${sched.subject}\nJam Mulai      : ${sched.timeStart}\nJam Selesai    : ${sched.timeEnd}\nKelas          : ${sched.school}\n\nPesan ini dikirim otomatis via Pengingat Mengajar. Mohon hadir tepat waktu. Terima Kasih`;

    try {
      const response = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: { 'Authorization': fonnteApiKey },
        body: new URLSearchParams({
          target: sched.whatsapp,
          message: message,
          countryCode: '62'
        })
      });

      const data = await response.json();
      
      if (data.status) {
        // Update status last_notified
        await supabase
          .from('schedules')
          .update({ last_notified: todayStr })
          .eq('id', sched.id);
        
        results.push({ id: sched.id, name: sched.name, status: 'success' });
        console.log(`Successfully sent to ${sched.name}`);
      } else {
        results.push({ id: sched.id, name: sched.name, status: 'failed', detail: data });
        console.log(`Failed to send to ${sched.name}:`, data);
      }
    } catch (err) {
      results.push({ id: sched.id, name: sched.name, status: 'error', error: err.message });
      console.error(`Error sending to ${sched.name}:`, err);
    }
  }

  return res.status(200).json({ 
    timestamp: now.toISOString(),
    day: currentDayName,
    targetTime: targetTimeStr,
    processed: results.length, 
    details: results 
  });
}
