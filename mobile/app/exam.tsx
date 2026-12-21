import { useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { ExamRow, RunningExam, heartbeat, listExams, recordEvent, saveAnswer, startExam, submitAttempt } from '../src/examApi';

const navy = '#0B1F4B';
const blue = '#1F5FE0';
const muted = '#68738F';

export default function ExamScreen() {
  const router = useRouter();
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [running, setRunning] = useState<RunningExam | null>(null);
  const [question, setQuestion] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState('—');
  const [result, setResult] = useState<{ score?: number; totalMarks?: number; percentage?: number } | null>(null);

  useEffect(() => { listExams().then((data) => setExams(data.exams || [])).catch((e) => setError(e.message)); }, []);

  useEffect(() => {
    if (!running) return;
    const tick = () => { const seconds = Math.max(0, Math.floor((new Date(running.attempt.deadline).getTime() - Date.now()) / 1000)); setRemaining(`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`); };
    tick();
    const timer = setInterval(tick, 1000);
    const beat = setInterval(() => heartbeat(running.attempt.id).catch(() => undefined), 20000);
    const appState = AppState.addEventListener('change', (state) => { if (state !== 'active') recordEvent(running.attempt.id, 'app_backgrounded').catch(() => undefined); });
    return () => { clearInterval(timer); clearInterval(beat); appState.remove(); };
  }, [running]);

  const current = running?.questions[question];
  const selected = current ? running.attempt.answers[current.id] : undefined;
  const open = async (exam: ExamRow) => { setBusy(true); setError(''); try { setRunning(await startExam(exam.id)); setQuestion(0); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to start this examination.'); } finally { setBusy(false); } };
  const choose = async (key: string) => { if (!running || !current) return; setRunning({ ...running, attempt: { ...running.attempt, answers: { ...running.attempt.answers, [current.id]: key } } }); try { await saveAnswer(running.attempt.id, current.id, key); } catch (e) { setError(e instanceof Error ? e.message : 'Answer could not be saved.'); } };
  const finish = async () => { if (!running) return; setBusy(true); try { const data = await submitAttempt(running.attempt.id); setResult(data.result); setRunning(null); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to submit.'); } finally { setBusy(false); } };
  const progress = useMemo(() => running ? `${question + 1} of ${running.questions.length}` : '', [running, question]);

  return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><ScrollView contentContainerStyle={styles.content}>
    <Pressable onPress={() => router.back()}><Text style={styles.back}>‹ Back to iPrime</Text></Pressable>
    {!running && !result && <><Text style={styles.eyebrow}>SECURE EXAM CENTRE</Text><Text style={styles.title}>Choose an examination</Text><Text style={styles.copy}>Official mocks use the same server-authoritative rules as the iPrime website. Offline practice remains a separate local mode.</Text><View style={styles.security}><Text style={styles.securityTitle}>Exam Guard active</Text><Text style={styles.copy}>The server controls the attempt, timer, question order, answer validation, heartbeat, rate limits, and final scoring.</Text></View>{error ? <Text style={styles.error}>{error}</Text> : null}{exams.map((exam) => <Pressable key={exam.id} disabled={busy || !exam.open} onPress={() => open(exam)} style={[styles.exam, !exam.open && styles.disabled]}><Text style={styles.examTitle}>{exam.title}</Text><Text style={styles.copy}>{exam.subject || exam.examType || 'iPrime examination'} · {exam.questionCount} questions · {exam.durationMinutes} minutes</Text><Text style={styles.action}>{exam.open ? (exam.inProgressAttemptId ? 'Resume examination' : 'Start examination') : 'Not currently open'}</Text></Pressable>)}</>}
    {running && current && <><Text style={styles.eyebrow}>SERVER-AUTHORIZED MOCK</Text><View style={styles.examHeader}><Text style={styles.title}>{running.exam.title}</Text><Text style={styles.timer}>{remaining}</Text></View><Text style={styles.copy}>{progress} · Answers save to the protected attempt</Text><View style={styles.question}><Text style={styles.questionText}>{current.text}</Text>{current.options.map((option) => <Pressable key={option.key} onPress={() => choose(option.key)} style={[styles.option, selected === option.key && styles.selected]}><Text style={styles.letter}>{option.label || option.key}</Text><Text style={styles.optionText}>{option.text}</Text></Pressable>)}</View>{error ? <Text style={styles.error}>{error}</Text> : null}<View style={styles.actions}>{question > 0 ? <Pressable onPress={() => setQuestion(question - 1)} style={styles.secondary}><Text style={styles.secondaryText}>Previous</Text></Pressable> : <View />}{question === running.questions.length - 1 ? <Pressable onPress={finish} style={styles.primary}><Text style={styles.primaryText}>{busy ? 'Submitting…' : 'Submit exam'}</Text></Pressable> : <Pressable onPress={() => setQuestion(question + 1)} style={styles.primary}><Text style={styles.primaryText}>Next</Text></Pressable>}</View></>}
    {result && <View style={styles.result}><Text style={styles.eyebrow}>EXAM COMPLETE</Text><Text style={styles.title}>{result.score ?? 0} / {result.totalMarks ?? 0}</Text><Text style={styles.copy}>{result.percentage ?? 0}% recorded by the server.</Text><Pressable onPress={() => { setResult(null); listExams().then((data) => setExams(data.exams || [])); }} style={styles.primary}><Text style={styles.primaryText}>Back to examinations</Text></Pressable></View>}
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: '#F7F9FD' }, content: { padding: 22, paddingBottom: 50 }, back: { color: blue, fontWeight: '800', marginBottom: 26 }, eyebrow: { color: blue, fontWeight: '800', fontSize: 11, letterSpacing: 1.2 }, title: { color: navy, fontSize: 29, fontWeight: '800', marginTop: 8 }, copy: { color: muted, lineHeight: 21, marginTop: 8 }, security: { backgroundColor: '#EAF1FF', padding: 16, borderRadius: 16, marginTop: 20 }, securityTitle: { color: navy, fontWeight: '800' }, error: { color: '#B42318', marginTop: 14, fontWeight: '700' }, exam: { backgroundColor: '#fff', borderRadius: 17, padding: 17, marginTop: 12, borderWidth: 1, borderColor: '#E1E6F0' }, disabled: { opacity: 0.5 }, examTitle: { color: navy, fontWeight: '800', fontSize: 17 }, action: { color: blue, fontWeight: '800', marginTop: 12 }, examHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }, timer: { color: '#B42318', fontWeight: '900', fontSize: 20 }, question: { backgroundColor: '#fff', borderRadius: 18, padding: 18, marginTop: 22, borderWidth: 1, borderColor: '#E1E6F0' }, questionText: { color: navy, fontWeight: '800', fontSize: 18, lineHeight: 27 }, option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#E1E6F0', borderRadius: 13, padding: 13, marginTop: 12 }, selected: { borderColor: blue, backgroundColor: '#EAF1FF' }, letter: { color: blue, fontWeight: '900' }, optionText: { color: navy, flex: 1 }, actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18, gap: 10 }, primary: { backgroundColor: navy, borderRadius: 13, paddingHorizontal: 18, paddingVertical: 14, alignItems: 'center', marginTop: 18 }, primaryText: { color: '#fff', fontWeight: '800' }, secondary: { borderWidth: 1, borderColor: '#CBD5E8', borderRadius: 13, paddingHorizontal: 18, paddingVertical: 13 }, secondaryText: { color: navy, fontWeight: '800' }, result: { marginTop: 80, alignItems: 'center' } });
