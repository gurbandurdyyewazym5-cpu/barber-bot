// Хранилище записей: файл data/bookings.json.
// Здесь вся работа с файлом и расчёт свободного времени.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'bookings.json');

// Рабочие часы: слоты каждый час с 10:00 до 19:00 включительно
const FIRST_HOUR = 10;
const LAST_HOUR = 19;
// На сколько дней вперёд можно записаться (сегодня + 6 дней)
const DAYS_AHEAD = 7;

const ALL_SLOTS = [];
for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) {
  ALL_SLOTS.push(`${String(h).padStart(2, '0')}:00`);
}

// --- Работа с файлом ---

function readBookings() {
  if (!fs.existsSync(DATA_FILE)) return [];
  const text = fs.readFileSync(DATA_FILE, 'utf8');
  if (text.trim() === '') return [];
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list : [];
  } catch (err) {
    // Не перезаписываем повреждённый файл, чтобы не потерять записи
    throw new Error(
      `Файл ${DATA_FILE} повреждён и не читается как JSON. ` +
        'Исправьте его вручную или переименуйте, чтобы бот создал новый.'
    );
  }
}

function writeBookings(list) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Сначала пишем во временный файл, потом подменяем: так файл
  // не останется наполовину записанным, если что-то пойдёт не так.
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

// --- Даты и время (по часам компьютера, на котором запущен бот) ---

// Дата в виде "2026-12-15"
function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Превращает "2026-12-15" + "10:00" в объект Date (местное время)
function toDateTime(dateKey, time) {
  return new Date(`${dateKey}T${time}:00`);
}

function isPast(dateKey, time) {
  return toDateTime(dateKey, time) <= new Date();
}

// Ближайшие DAYS_AHEAD дней, начиная с сегодня
function getNextDays() {
  const days = [];
  const today = new Date();
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    days.push(toDateKey(d));
  }
  return days;
}

function isBookableDate(dateKey) {
  return getNextDays().includes(dateKey);
}

// --- Слоты ---

// Свободные слоты на дату: не занятые и ещё не прошедшие
function getFreeSlots(dateKey, bookings = readBookings()) {
  const taken = new Set(bookings.filter((b) => b.date === dateKey).map((b) => b.time));
  return ALL_SLOTS.filter((t) => !taken.has(t) && !isPast(dateKey, t));
}

function isSlotFree(dateKey, time) {
  return ALL_SLOTS.includes(time) && getFreeSlots(dateKey).includes(time);
}

// Дни из ближайших DAYS_AHEAD, в которых есть хотя бы один свободный слот
function getAvailableDates() {
  const bookings = readBookings();
  return getNextDays().filter((d) => getFreeSlots(d, bookings).length > 0);
}

// --- Записи ---

function sortByDateTime(list) {
  return list.sort((a, b) => toDateTime(a.date, a.time) - toDateTime(b.date, b.time));
}

function isFuture(booking) {
  return !isPast(booking.date, booking.time);
}

// Создаёт запись. Возвращает её или null, если слот уже занят.
function addBooking({ userId, clientName, serviceId, date, time }) {
  if (!isBookableDate(date) || !isSlotFree(date, time)) return null;
  const bookings = readBookings();
  const booking = {
    id: crypto.randomUUID(),
    userId,
    clientName,
    serviceId,
    date,
    time,
    createdAt: new Date().toISOString(),
  };
  bookings.push(booking);
  writeBookings(bookings);
  return booking;
}

// Будущие записи одного клиента
function getUserBookings(userId) {
  return sortByDateTime(readBookings().filter((b) => b.userId === userId && isFuture(b)));
}

// Все будущие записи (для владельца)
function getFutureBookings() {
  return sortByDateTime(readBookings().filter(isFuture));
}

// Отменяет запись клиента. Возвращает удалённую запись или null.
function cancelBooking(bookingId, userId) {
  const bookings = readBookings();
  const index = bookings.findIndex((b) => b.id === bookingId && b.userId === userId);
  if (index === -1) return null;
  const [removed] = bookings.splice(index, 1);
  writeBookings(bookings);
  return removed;
}

module.exports = {
  DATA_FILE,
  getAvailableDates,
  getFreeSlots,
  isSlotFree,
  isPast,
  addBooking,
  getUserBookings,
  getFutureBookings,
  cancelBooking,
};
