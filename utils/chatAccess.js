
export function createChatAccess({ usersCollection, requestsCollection, connectionsCollection, messagesCollection }) {
  const low = (s) => String(s || '').toLowerCase();

  async function getRelation(meEmail, otherEmail) {
    const [a, b] = await Promise.all([
      usersCollection.findOne({ email: low(meEmail) }),
      usersCollection.findOne({ email: low(otherEmail) }),
    ]);
    if (!a || !b || a.email === b.email) return null;

    const meStudent = low(a.role) === 'student';
    const otherStudent = low(b.role) === 'student';

    if (meStudent && otherStudent) return null; // student-student kono chat nai

    if (!meStudent && !otherStudent) {
      const c = await connectionsCollection.findOne({
        status: 'accepted',
        $or: [
          { fromEmail: a.email, toEmail: b.email },
          { fromEmail: b.email, toEmail: a.email },
        ],
      });
      return c ? 'peer' : null;
    }

    // ekjon student, ekjon supervisor
    const student = meStudent ? a : b;
    const supervisor = meStudent ? b : a;
    const accepted = await requestsCollection.findOne({
      status: 'accepted',
      studentEmail: student.email,
      recipientEmail: supervisor.email,
    });
    if (!accepted) return null;
    return meStudent ? 'supervised' : 'supervises';
  }

  // message pathano jabe kina (student prothome pathate parbe na)
  async function checkSend(meEmail, otherEmail) {
    const relation = await getRelation(meEmail, otherEmail);
    if (!relation) {
      return { ok: false, message: 'You are not allowed to message this user.' };
    }
    if (relation === 'supervised') {
      // ami student: supervisor age message na pathale reply kora jabe na
      const first = await messagesCollection.findOne({ from: low(otherEmail), to: low(meEmail) });
      if (!first) {
        return { ok: false, message: 'Your supervisor must message you first.' };
      }
    }
    return { ok: true, relation };
  }

  return { getRelation, checkSend };
}