// Точка входа: настройки, запуск бота и все обработчики.

const path = require('path');
const fs = require('fs');

const ENV_FILE = path.join(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_FILE, quiet: true });

const { Bot, InlineKeyboard, Keyboard, GrammyError, HttpError } = require('grammy');
const { services, CURRENCY, getServiceById } = require('./services');
const storage = require('./storage');

// ---------- Проверка настроек ----------

const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const OWNER_ID_RAW = (process.env.OWNER_ID || '').trim();

if (!BOT_TOKEN) {
  const hint = fs.existsSync(ENV_FILE)
    ? 'Файл .env найден, но строка BOT_TOKEN= в нём пустая.'
    : 'Файл .env не найден в папке проекта.';
  console.error(
    [
      '',
      'Бот не запущен: не указан токен бота.',
      hint,
      '',
      'Что сделать:',
      '  1. Скопируйте файл .env.example и назовите копию .env',
      '  2. Получите токен у @BotFather в Telegram (команда /newbot)',
      '  3. Впишите его в .env после BOT_TOKEN=  (без пробелов и кавычек)',
      '  4. Снова выполните: npm start',
      '',
    ].join('\n')
  );
  process.exit(1);
}

let OWNER_ID = null;
if (OWNER_ID_RAW === '') {
  console.warn(
    'Внимание: OWNER_ID в .env не указан. Уведомления владельцу не будут отправляться, /list недоступна.\n' +
      'Напишите боту /myid, впишите полученное число в .env после OWNER_ID= и перезапустите бота.'
  );
} else if (/^\d+$/.test(OWNER_ID_RAW)) {
  OWNER_ID = Number(OWNER_ID_RAW);
} else {
  console.warn(
    `Внимание: OWNER_ID="${OWNER_ID_RAW}" не похож на Telegram ID (нужно только число). ` +
      'Уведомления владельцу не будут отправляться. Узнайте свой ID командой /myid.'
  );
}

const bot = new Bot(BOT_TOKEN);

// ---------- Тексты и форматирование ----------

const BTN_BOOK = 'Записаться';
const BTN_MY = 'Мои записи';
const BTN_PRICE = 'Прайс';

const mainMenu = new Keyboard().text(BTN_BOOK).text(BTN_MY).row().text(BTN_PRICE).resized();

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

// "2026-12-15" -> "вт, 15.12"
function formatDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${weekday}, ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

function serviceName(serviceId) {
  const s = getServiceById(serviceId);
  return s ? s.name : serviceId;
}

function bookingText(b) {
  return `Услуга: ${serviceName(b.serviceId)}\nДата: ${formatDate(b.date)}\nВремя: ${b.time}\nИмя: ${b.clientName}`;
}

// ---------- Уведомление владельца ----------

async function notifyOwner(text) {
  if (!OWNER_ID) return;
  try {
    await bot.api.sendMessage(OWNER_ID, text);
  } catch (err) {
    console.error(
      'Не удалось отправить уведомление владельцу. Владелец должен хотя бы раз написать боту /start. ' +
        `Ошибка: ${err.message}`
    );
  }
}

// ---------- Состояние диалога записи ----------
// Хранится в памяти: userId -> { serviceId, date, time, clientName, step }.
// Если бот перезапустить посреди записи, клиент просто начнёт заново.

const drafts = new Map();

// ---------- Клавиатуры шагов записи ----------

function servicesKeyboard() {
  const kb = new InlineKeyboard();
  for (const s of services) {
    kb.text(`${s.name} — ${s.price} ${CURRENCY}`, `svc|${s.id}`).row();
  }
  return kb;
}

function datesKeyboard(serviceId) {
  const kb = new InlineKeyboard();
  storage.getAvailableDates().forEach((d, i) => {
    kb.text(formatDate(d), `date|${serviceId}|${d}`);
    if (i % 2 === 1) kb.row();
  });
  return kb.row().text('« Назад к услугам', 'back|services');
}

function timesKeyboard(serviceId, dateKey) {
  const kb = new InlineKeyboard();
  storage.getFreeSlots(dateKey).forEach((t, i) => {
    kb.text(t, `time|${serviceId}|${dateKey}|${t}`);
    if (i % 4 === 3) kb.row();
  });
  return kb.row().text('« Назад к датам', `back|dates|${serviceId}`);
}

// Показ шагов (редактируем то же сообщение, чтобы чат не засорялся)
async function showServices(ctx, edit) {
  const text = 'Шаг 1 из 4. Выберите услугу:';
  if (edit) return ctx.editMessageText(text, { reply_markup: servicesKeyboard() });
  return ctx.reply(text, { reply_markup: servicesKeyboard() });
}

async function showDates(ctx, serviceId) {
  if (storage.getAvailableDates().length === 0) {
    return ctx.editMessageText('К сожалению, на ближайшие 7 дней свободного времени нет.');
  }
  return ctx.editMessageText(`Услуга: ${serviceName(serviceId)}\n\nШаг 2 из 4. Выберите дату:`, {
    reply_markup: datesKeyboard(serviceId),
  });
}

async function showTimes(ctx, serviceId, dateKey, note = '') {
  if (storage.getFreeSlots(dateKey).length === 0) {
    return ctx.editMessageText(`${note}На ${formatDate(dateKey)} свободного времени не осталось. Выберите другую дату:`, {
      reply_markup: datesKeyboard(serviceId),
    });
  }
  return ctx.editMessageText(
    `${note}Услуга: ${serviceName(serviceId)}\nДата: ${formatDate(dateKey)}\n\nШаг 3 из 4. Выберите время:`,
    { reply_markup: timesKeyboard(serviceId, dateKey) }
  );
}

// ---------- Команды ----------

bot.command('start', async (ctx) => {
  drafts.delete(ctx.from.id);
  await ctx.reply(
    'Здравствуйте! Это бот записи в барбершоп.\n\n' +
      `«${BTN_BOOK}» — выбрать услугу, дату и время\n` +
      `«${BTN_MY}» — посмотреть или отменить запись\n` +
      `«${BTN_PRICE}» — услуги и цены`,
    { reply_markup: mainMenu }
  );
});

bot.command('myid', async (ctx) => {
  await ctx.reply(`Ваш Telegram ID: ${ctx.from.id}`);
});

bot.command('list', async (ctx) => {
  if (!OWNER_ID || ctx.from.id !== OWNER_ID) {
    return ctx.reply('Нет доступа.');
  }
  const list = storage.getFutureBookings();
  if (list.length === 0) return ctx.reply('Будущих записей нет.');

  const lines = [`Будущие записи (${list.length}):`];
  let currentDate = null;
  for (const b of list) {
    if (b.date !== currentDate) {
      currentDate = b.date;
      lines.push('', `📅 ${formatDate(b.date)}`);
    }
    lines.push(`${b.time} — ${serviceName(b.serviceId)}, ${b.clientName}`);
  }
  await ctx.reply(lines.join('\n'));
});

// ---------- Кнопки главного меню ----------

bot.hears(BTN_PRICE, async (ctx) => {
  const lines = services.map((s) => `• ${s.name} — ${s.price} ${CURRENCY}`);
  await ctx.reply(`Прайс:\n\n${lines.join('\n')}`);
});

bot.hears(BTN_BOOK, async (ctx) => {
  drafts.delete(ctx.from.id);
  await showServices(ctx, false);
});

function myBookingsView(userId) {
  const list = storage.getUserBookings(userId);
  if (list.length === 0) {
    return { text: 'У вас нет предстоящих записей.', keyboard: undefined };
  }
  const kb = new InlineKeyboard();
  const lines = ['Ваши записи:'];
  list.forEach((b, i) => {
    lines.push('', `${i + 1}. ${serviceName(b.serviceId)}\n${formatDate(b.date)} в ${b.time}`);
    kb.text(`Отменить №${i + 1} (${formatDate(b.date)} ${b.time})`, `cancel|${b.id}`).row();
  });
  return { text: lines.join('\n'), keyboard: kb };
}

bot.hears(BTN_MY, async (ctx) => {
  drafts.delete(ctx.from.id);
  const view = myBookingsView(ctx.from.id);
  await ctx.reply(view.text, { reply_markup: view.keyboard });
});

// ---------- Нажатия inline-кнопок ----------

bot.on('callback_query:data', async (ctx) => {
  const parts = ctx.callbackQuery.data.split('|');
  const action = parts[0];
  const userId = ctx.from.id;

  // Шаг 1 -> 2: выбрана услуга
  if (action === 'svc') {
    const [, serviceId] = parts;
    await ctx.answerCallbackQuery();
    if (!getServiceById(serviceId)) return showServices(ctx, true);
    return showDates(ctx, serviceId);
  }

  // Шаг 2 -> 3: выбрана дата
  if (action === 'date') {
    const [, serviceId, dateKey] = parts;
    await ctx.answerCallbackQuery();
    if (!storage.getAvailableDates().includes(dateKey)) {
      return showDates(ctx, serviceId);
    }
    return showTimes(ctx, serviceId, dateKey);
  }

  // Шаг 3 -> 4: выбрано время, просим имя
  if (action === 'time') {
    const [, serviceId, dateKey, time] = parts;
    if (!storage.isSlotFree(dateKey, time)) {
      await ctx.answerCallbackQuery({ text: 'Это время уже занято, выберите другое.', show_alert: true });
      return showTimes(ctx, serviceId, dateKey);
    }
    await ctx.answerCallbackQuery();
    drafts.set(userId, { step: 'name', serviceId, date: dateKey, time });
    return ctx.editMessageText(
      `Услуга: ${serviceName(serviceId)}\nДата: ${formatDate(dateKey)}\nВремя: ${time}\n\n` +
        'Шаг 4 из 4. Напишите ваше имя одним сообщением:'
    );
  }

  // Кнопки «Назад»
  if (action === 'back') {
    await ctx.answerCallbackQuery();
    drafts.delete(userId);
    if (parts[1] === 'dates') return showDates(ctx, parts[2]);
    return showServices(ctx, true);
  }

  // Подтверждение записи
  if (action === 'confirm') {
    const draft = drafts.get(userId);
    if (!draft || draft.step !== 'confirm') {
      await ctx.answerCallbackQuery();
      return ctx.editMessageText(`Эта запись устарела. Нажмите «${BTN_BOOK}», чтобы начать заново.`);
    }
    const booking = storage.addBooking({
      userId,
      clientName: draft.clientName,
      serviceId: draft.serviceId,
      date: draft.date,
      time: draft.time,
    });
    drafts.delete(userId);
    if (!booking) {
      await ctx.answerCallbackQuery({ text: 'Пока вы подтверждали, это время заняли.', show_alert: true });
      return showTimes(ctx, draft.serviceId, draft.date, 'Выбранное время уже занято.\n\n');
    }
    await ctx.answerCallbackQuery({ text: 'Готово!' });
    await ctx.editMessageText(`✅ Вы записаны!\n\n${bookingText(booking)}\n\nЖдём вас!`);
    await notifyOwner(`🆕 Новая запись\n\n${bookingText(booking)}`);
    return;
  }

  // Отказ на шаге подтверждения
  if (action === 'abort') {
    drafts.delete(userId);
    await ctx.answerCallbackQuery();
    return ctx.editMessageText(`Запись не оформлена. Нажмите «${BTN_BOOK}», чтобы начать заново.`);
  }

  // Отмена существующей записи из «Мои записи»
  if (action === 'cancel') {
    const [, bookingId] = parts;
    const removed = storage.cancelBooking(bookingId, userId);
    if (!removed) {
      await ctx.answerCallbackQuery({ text: 'Эта запись уже отменена или не найдена.' });
    } else {
      await ctx.answerCallbackQuery({ text: 'Запись отменена.' });
      await notifyOwner(`❌ Запись отменена\n\n${bookingText(removed)}`);
    }
    const view = myBookingsView(userId);
    const prefix = removed ? `Запись на ${formatDate(removed.date)} в ${removed.time} отменена.\n\n` : '';
    return ctx.editMessageText(prefix + view.text, { reply_markup: view.keyboard });
  }

  await ctx.answerCallbackQuery();
});

// ---------- Ввод имени ----------

bot.on('message:text', async (ctx) => {
  const draft = drafts.get(ctx.from.id);
  if (!draft || draft.step !== 'name') {
    return ctx.reply('Выберите действие кнопкой в меню.', { reply_markup: mainMenu });
  }

  const name = ctx.message.text.trim();
  if (name.length < 2 || name.length > 50 || name.startsWith('/')) {
    return ctx.reply('Пожалуйста, напишите имя (от 2 до 50 символов).');
  }

  draft.clientName = name;
  draft.step = 'confirm';
  const kb = new InlineKeyboard().text('✅ Подтвердить', 'confirm').text('✖️ Отмена', 'abort');
  await ctx.reply(
    `Проверьте запись:\n\n${bookingText({ ...draft, clientName: name })}\n\nВсё верно?`,
    { reply_markup: kb }
  );
});

// ---------- Ошибки и запуск ----------

bot.catch((err) => {
  const e = err.error;
  if (e instanceof GrammyError) {
    // Нажали ту же кнопку дважды — Telegram отвечает «message is not modified», это не страшно
    if (e.description.includes('message is not modified')) return;
    console.error('Ошибка Telegram:', e.description);
  } else if (e instanceof HttpError) {
    console.error('Нет связи с Telegram:', e.message);
  } else {
    console.error('Ошибка при обработке сообщения:', e);
  }
  // Сообщаем пользователю, чтобы он не ждал молча
  err.ctx.reply('Что-то пошло не так. Попробуйте ещё раз или нажмите /start.').catch(() => {});
});

bot
  .start({
    onStart: (me) => {
      console.log(`Бот @${me.username} запущен. Остановить: Ctrl+C`);
      console.log(`Записи хранятся в ${storage.DATA_FILE}`);
    },
  })
  .catch((err) => {
    if (err instanceof GrammyError && err.error_code === 401) {
      console.error(
        '\nTelegram не принял токен (ошибка 401). Проверьте BOT_TOKEN в файле .env: ' +
          'его нужно скопировать у @BotFather целиком, без пробелов и кавычек.\n'
      );
    } else if (err instanceof GrammyError && err.error_code === 409) {
      console.error('\nБот уже запущен в другом окне. Закройте его (Ctrl+C) и запустите снова.\n');
    } else {
      console.error('\nНе удалось запустить бота:', err.message, '\nПроверьте подключение к интернету.\n');
    }
    process.exit(1);
  });

process.once('SIGINT', () => bot.stop());
process.once('SIGTERM', () => bot.stop());
