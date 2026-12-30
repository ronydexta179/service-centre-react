import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  getReactNativePersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  onAuthStateChanged,
} from 'firebase/auth';
import { Ionicons } from '@expo/vector-icons';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};
const API_URL = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '');

const firebaseApp = getApps()[0] || initializeApp(firebaseConfig);
let auth;
try {
  auth = initializeAuth(firebaseApp, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
} catch {
  auth = getAuth(firebaseApp);
}

let sessionToken = '';

async function createSession(user) {
  const firebaseToken = await user.getIdToken(true);
  const response = await fetch(`${API_URL}/auth/session`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${firebaseToken}`, 'Content-Type': 'application/json' },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Could not create a session.');
  sessionToken = result.token;
  return sessionToken;
}

async function apiRequest(user, path, options = {}) {
  if (!sessionToken) await createSession(user);
  const send = (token) =>
    fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  let response = await send(sessionToken);
  if (response.status === 401) {
    await createSession(user);
    response = await send(sessionToken);
  }
  const result = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

const colors = {
  navy: '#172554',
  blue: '#2563eb',
  background: '#f4f7fb',
  surface: '#ffffff',
  text: '#111827',
  muted: '#64748b',
  border: '#e2e8f0',
  danger: '#dc2626',
  success: '#16a34a',
  warning: '#d97706',
};

function IconButton({ name, onPress, color = colors.navy, size = 22 }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}>
      <Ionicons name={name} size={size} color={color} />
    </Pressable>
  );
}

function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function EmptyState({ text }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="file-tray-outline" size={38} color={colors.muted} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('Enter your name.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(credential.user, { displayName: name.trim() });
      }
    } catch (err) {
      setError(err.message.replace('Firebase: ', ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.authPage}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.authContent}>
        <View style={styles.brandIcon}>
          <Ionicons name="construct" size={30} color="#fff" />
        </View>
        <Text style={styles.eyebrow}>SERVICE CENTRE</Text>
        <Text style={styles.authTitle}>{mode === 'login' ? 'Welcome back' : 'Create account'}</Text>
        <Text style={styles.authSubtitle}>Manage your service records on the go.</Text>
        {mode === 'signup' && (
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Full name"
            style={styles.input}
            autoCapitalize="words"
          />
        )}
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Email address"
          style={styles.input}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          style={styles.input}
          secureTextEntry
          autoComplete="password"
        />
        {!!error && <Text style={styles.errorText}>{error}</Text>}
        <Pressable style={({ pressed }) => [styles.primaryButton, pressed && { opacity: 0.85 }]} onPress={submit} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : (
            <Text style={styles.primaryButtonText}>{mode === 'login' ? 'Sign in' : 'Create account'}</Text>
          )}
        </Pressable>
        <Pressable style={styles.textButton} onPress={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          <Text style={styles.textButtonText}>
            {mode === 'login' ? 'New here? Create an account' : 'Already registered? Sign in'}
          </Text>
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function DashboardScreen({ user }) {
  const [data, setData] = useState({ records: [], calls: [], appliances: [], invoices: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [records, calls, appliances, invoices] = await Promise.all([
        apiRequest(user, '/api/records'),
        apiRequest(user, '/api/calls'),
        apiRequest(user, '/api/appliances'),
        apiRequest(user, '/api/invoices'),
      ]);
      setData({ records, calls, appliances, invoices });
    } catch (err) {
      Alert.alert('Could not load dashboard', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [user]);

  const jobs = data.records.filter((record) => record.recordType !== 'gatePass');
  const pending = jobs.filter((record) => record.status === 'Pending').length;
  const ready = jobs.filter((record) => record.status === 'Ready').length;
  const pendingCalls = data.calls.filter((call) => call.status === 'Pending').length;
  const ongoingJobs = data.appliances.filter((job) => job.status !== 'Job completed').length;

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={colors.blue} /></View>;

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.pageContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.blue} />}
    >
      <Text style={styles.screenTitle}>Overview</Text>
      <View style={styles.statsGrid}>
        <Card style={styles.statCard}><Text style={styles.statNumber}>{pending}</Text><Text style={styles.statLabel}>Pending jobs</Text></Card>
        <Card style={styles.statCard}><Text style={styles.statNumber}>{ready}</Text><Text style={styles.statLabel}>Ready</Text></Card>
        <Card style={styles.statCard}><Text style={styles.statNumber}>{pendingCalls}</Text><Text style={styles.statLabel}>Pending calls</Text></Card>
        <Card style={styles.statCard}><Text style={styles.statNumber}>{ongoingJobs}</Text><Text style={styles.statLabel}>Appliance jobs</Text></Card>
      </View>
      <Card>
        <Text style={styles.sectionTitle}>Recent service records</Text>
        {jobs.slice(0, 6).map((record) => (
          <View key={record.id} style={styles.listRow}>
            <View style={styles.rowIcon}><Ionicons name="clipboard-outline" size={20} color={colors.blue} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{record.jobCard || 'Job card'}</Text>
              <Text style={styles.rowMeta}>{record.itemType || 'Uncategorized'} • {record.model}</Text>
            </View>
            <Text style={styles.statusText}>{record.status}</Text>
          </View>
        ))}
        {!jobs.length && <EmptyState text="No service records yet" />}
      </Card>
    </ScrollView>
  );
}

const emptyRecord = {
  recordType: 'jobCard',
  jobCard: '',
  gatePassNumber: '',
  date: new Date().toISOString().slice(0, 10),
  collectionDate: new Date().toISOString().slice(0, 10),
  itemType: 'Uncategorized',
  model: '',
  serial: '',
  issue: '',
  status: 'Pending',
  contact: '',
  destination: '',
  clientName: '',
  technician: '',
  remarks: '',
};

function RecordsScreen({ user }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyRecord);
  const [saving, setSaving] = useState(false);

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      setRecords(await apiRequest(user, '/api/records'));
    } catch (err) {
      Alert.alert('Could not load records', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [user]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return records;
    return records.filter((record) =>
      [record.jobCard, record.gatePassNumber, record.model, record.serial, record.itemType, record.clientName]
        .some((value) => String(value || '').toLowerCase().includes(needle))
    );
  }, [records, search]);

  const openNew = () => {
    setEditing(null);
    setForm({ ...emptyRecord });
    setModalVisible(true);
  };

  const openEdit = (record) => {
    setEditing(record);
    setForm({ ...emptyRecord, ...record });
    setModalVisible(true);
  };

  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    if (form.recordType === 'gatePass') {
      if (!form.gatePassNumber || !form.model || !form.serial || !form.collectionDate || !form.destination || !form.clientName) {
        Alert.alert('Missing information', 'Complete the required gate-pass fields.');
        return;
      }
    } else if (!form.jobCard || !form.model || !form.issue || !form.contact) {
      Alert.alert('Missing information', 'Enter job card, model, issue, and contact.');
      return;
    }
    setSaving(true);
    try {
      const saved = await apiRequest(user, editing ? `/api/records/${editing.id}` : '/api/records', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(form),
      });
      setModalVisible(false);
      await load(true);
      if (saved?.collectedJobCards?.length) {
        Alert.alert('Saved', `${saved.collectedJobCards.length} matching job card(s) marked collected.`);
      }
    } catch (err) {
      Alert.alert('Could not save record', err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = (record) => {
    Alert.alert('Delete record?', 'This will permanently remove the record.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiRequest(user, `/api/records/${record.id}`, { method: 'DELETE' });
            setRecords((current) => current.filter((item) => item.id !== record.id));
          } catch (err) {
            Alert.alert('Could not delete record', err.message);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.tabPage} edges={['top']}>
      <View style={styles.toolbar}>
        <Text style={styles.screenTitle}>Records</Text>
        <IconButton name="add-circle" size={30} color={colors.blue} onPress={openNew} />
      </View>
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search records" style={styles.searchInput} />
      </View>
      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color={colors.blue} /></View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.blue} />}
          ListEmptyComponent={<EmptyState text="No matching records" />}
          renderItem={({ item }) => (
            <Pressable onPress={() => openEdit(item)}>
              <Card style={styles.recordCard}>
                <View style={styles.recordTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {item.recordType === 'gatePass' ? item.gatePassNumber : item.jobCard}
                    </Text>
                    <Text style={styles.rowMeta}>{item.itemType || 'Uncategorized'} • {item.model}</Text>
                  </View>
                  <IconButton name="trash-outline" size={19} color={colors.danger} onPress={() => remove(item)} />
                </View>
                <Text style={styles.issueText} numberOfLines={2}>{item.issue || item.destination || ''}</Text>
                {!!item.status && <Text style={[styles.statusPill, item.status === 'Ready' && { backgroundColor: '#dcfce7', color: '#166534' }]}>{item.status}</Text>}
              </Card>
            </Pressable>
          )}
        />
      )}
      <Modal visible={modalVisible} animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <SafeAreaView style={styles.modalPage}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editing ? 'Edit record' : 'New record'}</Text>
            <IconButton name="close" size={26} onPress={() => setModalVisible(false)} />
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Record type</Text>
            <View style={styles.segment}>
              {['jobCard', 'gatePass'].map((type) => (
                <Pressable key={type} style={[styles.segmentButton, form.recordType === type && styles.segmentButtonActive]} onPress={() => setField('recordType', type)}>
                  <Text style={[styles.segmentText, form.recordType === type && styles.segmentTextActive]}>
                    {type === 'jobCard' ? 'Job card' : 'Gate pass'}
                  </Text>
                </Pressable>
              ))}
            </View>
            {form.recordType === 'jobCard' ? (
              <>
                <Field label="Job card number" value={form.jobCard} onChange={(value) => setField('jobCard', value)} />
                <Field label="Date (YYYY-MM-DD)" value={form.date} onChange={(value) => setField('date', value)} />
                <Field label="Item type" value={form.itemType} onChange={(value) => setField('itemType', value)} />
                <Field label="Model" value={form.model} onChange={(value) => setField('model', value)} />
                <Field label="Serial" value={form.serial} onChange={(value) => setField('serial', value)} />
                <Field label="Issue" value={form.issue} onChange={(value) => setField('issue', value)} multiline />
                <Field label="Contact" value={form.contact} onChange={(value) => setField('contact', value)} keyboardType="phone-pad" />
                <Field label="Technician" value={form.technician} onChange={(value) => setField('technician', value)} />
                <Text style={styles.fieldLabel}>Status</Text>
                <View style={styles.chips}>
                  {['Pending', 'Ready', 'Waiting-Spare', 'Collected', 'Replaced with new'].map((status) => (
                    <Pressable key={status} style={[styles.chip, form.status === status && styles.chipActive]} onPress={() => setField('status', status)}>
                      <Text style={[styles.chipText, form.status === status && styles.chipTextActive]}>{status}</Text>
                    </Pressable>
                  ))}
                </View>
                <Field label="Remarks" value={form.remarks} onChange={(value) => setField('remarks', value)} multiline />
              </>
            ) : (
              <>
                <Field label="Gate pass number" value={form.gatePassNumber} onChange={(value) => setField('gatePassNumber', value)} />
                <Field label="Collection date (YYYY-MM-DD)" value={form.collectionDate} onChange={(value) => setField('collectionDate', value)} />
                <Field label="Item type" value={form.itemType} onChange={(value) => setField('itemType', value)} />
                <Field label="Model" value={form.model} onChange={(value) => setField('model', value)} />
                <Field label="Serial" value={form.serial} onChange={(value) => setField('serial', value)} />
                <Field label="Destination" value={form.destination} onChange={(value) => setField('destination', value)} />
                <Field label="Client name" value={form.clientName} onChange={(value) => setField('clientName', value)} />
              </>
            )}
            <Pressable style={styles.primaryButton} onPress={save} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>{editing ? 'Update record' : 'Save record'}</Text>}
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function CallsScreen({ user }) {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    callerName: '',
    contact: '',
    recordedDate: new Date().toISOString().slice(0, 10),
    recordedTime: new Date().toTimeString().slice(0, 5),
    hasItem: false,
    itemType: '',
    model: '',
    issue: '',
    status: 'Pending',
  });

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      setCalls(await apiRequest(user, '/api/calls'));
    } catch (err) {
      Alert.alert('Could not load calls', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [user]);

  const filtered = calls.filter((call) =>
    [call.callerName, call.contact, call.issue, call.itemType, call.model]
      .some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()))
  );

  const openNew = () => {
    setEditing(null);
    setForm({
      callerName: '',
      contact: '',
      recordedDate: new Date().toISOString().slice(0, 10),
      recordedTime: new Date().toTimeString().slice(0, 5),
      hasItem: false,
      itemType: '',
      model: '',
      issue: '',
      status: 'Pending',
    });
    setModalVisible(true);
  };

  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const save = async () => {
    if (!form.callerName || !form.contact || !form.issue) {
      Alert.alert('Missing information', 'Enter caller name, contact, and issue.');
      return;
    }
    try {
      await apiRequest(user, editing ? `/api/calls/${editing.id}` : '/api/calls', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(form),
      });
      setModalVisible(false);
      await load(true);
    } catch (err) {
      Alert.alert('Could not save call', err.message);
    }
  };

  const markSorted = async (call) => {
    try {
      const saved = await apiRequest(user, `/api/calls/${call.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...call, status: 'Sorted' }),
      });
      setCalls((current) => current.map((item) => item.id === saved.id ? saved : item));
    } catch (err) {
      Alert.alert('Could not update call', err.message);
    }
  };

  return (
    <SafeAreaView style={styles.tabPage} edges={['top']}>
      <View style={styles.toolbar}>
        <Text style={styles.screenTitle}>Calls</Text>
        <IconButton name="add-circle" size={30} color={colors.blue} onPress={openNew} />
      </View>
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search calls" style={styles.searchInput} />
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator size="large" color={colors.blue} /></View> : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.blue} />}
          ListEmptyComponent={<EmptyState text="No matching calls" />}
          renderItem={({ item }) => (
            <Card style={styles.recordCard}>
              <View style={styles.recordTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{item.callerName}</Text>
                  <Text style={styles.rowMeta}>{item.contact} • {item.recordedDate} {item.recordedTime}</Text>
                </View>
                {item.status === 'Pending' ? (
                  <Pressable onPress={() => markSorted(item)} style={styles.smallButton}>
                    <Text style={styles.smallButtonText}>Mark sorted</Text>
                  </Pressable>
                ) : (
                  <Text style={[styles.statusPill, { backgroundColor: '#dcfce7', color: '#166534' }]}>Sorted</Text>
                )}
              </View>
              <Text style={styles.issueText}>{item.issue}</Text>
            </Card>
          )}
        />
      )}
      <Modal visible={modalVisible} animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <SafeAreaView style={styles.modalPage}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editing ? 'Edit call' : 'Record call'}</Text>
            <IconButton name="close" size={26} onPress={() => setModalVisible(false)} />
          </View>
          <ScrollView contentContainerStyle={styles.formContent}>
            <Field label="Caller name" value={form.callerName} onChange={(value) => setField('callerName', value)} />
            <Field label="Contact" value={form.contact} onChange={(value) => setField('contact', value)} keyboardType="phone-pad" />
            <Field label="Date (YYYY-MM-DD)" value={form.recordedDate} onChange={(value) => setField('recordedDate', value)} />
            <Field label="Time (HH:mm)" value={form.recordedTime} onChange={(value) => setField('recordedTime', value)} />
            <Field label="Issue" value={form.issue} onChange={(value) => setField('issue', value)} multiline />
            <Field label="Item type (optional)" value={form.itemType} onChange={(value) => setField('itemType', value)} />
            <Field label="Model (optional)" value={form.model} onChange={(value) => setField('model', value)} />
            <Pressable style={styles.primaryButton} onPress={save}>
              <Text style={styles.primaryButtonText}>{editing ? 'Update call' : 'Save call'}</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const resourceConfigs = {
  appliances: {
    title: 'Home appliances',
    endpoint: '/api/appliances',
    fields: [
      ['date', 'Registration date'],
      ['item', 'Item'],
      ['model', 'Model'],
      ['name', 'Customer'],
      ['contact', 'Contact'],
      ['location', 'Location'],
      ['issue', 'Issue'],
    ],
  },
  deliveries: {
    title: 'Delivery notes',
    endpoint: '/api/receive-notes',
    fields: [
      ['deliveryDate', 'Delivery date'],
      ['fromWhere', 'From'],
      ['toWhere', 'To'],
      ['item', 'Item'],
      ['model', 'Model'],
      ['serial', 'Serial'],
    ],
  },
  repairs: {
    title: 'Store repairs',
    endpoint: '/api/store-repairs',
    fields: [
      ['store', 'Store'],
      ['jobCardOrCustomer', 'Job card / Customer'],
      ['contact', 'Contact'],
      ['category', 'Category'],
      ['model', 'Model'],
      ['serial', 'Serial'],
      ['status', 'Status'],
      ['issue', 'Issue'],
    ],
  },
  pettyCash: {
    title: 'Petty cash',
    endpoint: '/api/petty-cash',
    fields: [
      ['date', 'Date'],
      ['time', 'Time'],
      ['whereUsed', 'Where used'],
      ['amount', 'Amount'],
    ],
  },
};

function ResourceScreen({ route, user }) {
  const config = resourceConfigs[route.params.resource];
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [form, setForm] = useState({});
  const [editing, setEditing] = useState(null);

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      setItems(await apiRequest(user, config.endpoint));
    } catch (err) {
      Alert.alert(`Could not load ${config.title}`, err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [user, config.endpoint]);

  const filtered = items.filter((item) =>
    Object.values(item).some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()))
  );

  const openNew = () => {
    setEditing(null);
    setForm(Object.fromEntries(config.fields.map(([key]) => [key, ''])));
    setModalVisible(true);
  };

  const openEdit = (item) => {
    setEditing(item);
    setForm({ ...item });
    setModalVisible(true);
  };

  const save = async () => {
    try {
      const payload = { ...form };
      for (const [key] of config.fields) {
        if (key === 'amount') payload[key] = Number(payload[key]);
      }
      await apiRequest(user, editing ? `${config.endpoint}/${editing.id}` : config.endpoint, {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      setModalVisible(false);
      await load(true);
    } catch (err) {
      Alert.alert('Could not save', err.message);
    }
  };

  const remove = (item) => {
    Alert.alert('Delete?', 'This will permanently remove the item.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiRequest(user, `${config.endpoint}/${item.id}`, { method: 'DELETE' });
            setItems((current) => current.filter((entry) => entry.id !== item.id));
          } catch (err) {
            Alert.alert('Could not delete', err.message);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.tabPage} edges={['top']}>
      <View style={styles.toolbar}>
        <Text style={styles.screenTitle}>{config.title}</Text>
        <IconButton name="add-circle" size={30} color={colors.blue} onPress={openNew} />
      </View>
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={search} onChangeText={setSearch} placeholder={`Search ${config.title.toLowerCase()}`} style={styles.searchInput} />
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator size="large" color={colors.blue} /></View> : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.blue} />}
          ListEmptyComponent={<EmptyState text="No entries yet" />}
          renderItem={({ item }) => (
            <Pressable onPress={() => openEdit(item)}>
              <Card style={styles.recordCard}>
                <View style={styles.recordTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{item.name || item.item || item.jobCardOrCustomer || item.callerName || item.whereUsed || 'Entry'}</Text>
                    <Text style={styles.rowMeta} numberOfLines={2}>
                      {config.fields.map(([key]) => item[key]).filter(Boolean).slice(0, 4).join(' • ')}
                    </Text>
                  </View>
                  <IconButton name="trash-outline" size={19} color={colors.danger} onPress={() => remove(item)} />
                </View>
              </Card>
            </Pressable>
          )}
        />
      )}
      <Modal visible={modalVisible} animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <SafeAreaView style={styles.modalPage}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editing ? 'Edit entry' : 'New entry'}</Text>
            <IconButton name="close" size={26} onPress={() => setModalVisible(false)} />
          </View>
          <ScrollView contentContainerStyle={styles.formContent}>
            {config.fields.map(([key, label]) => (
              <Field
                key={key}
                label={label}
                value={form[key]}
                onChange={(value) => setForm((current) => ({ ...current, [key]: value }))}
                keyboardType={key === 'amount' ? 'decimal-pad' : 'default'}
              />
            ))}
            <Pressable style={styles.primaryButton} onPress={save}>
              <Text style={styles.primaryButtonText}>{editing ? 'Update entry' : 'Save entry'}</Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, multiline = false, keyboardType = 'default' }) {
  return (
    <View>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={String(value || '')}
        onChangeText={onChange}
        style={[styles.input, multiline && styles.multiline]}
        multiline={multiline}
        keyboardType={keyboardType}
      />
    </View>
  );
}

function MoreScreen({ navigation, user }) {
  const options = [
    { resource: 'appliances', title: 'Home appliances', icon: 'home-outline' },
    { resource: 'deliveries', title: 'Delivery notes', icon: 'archive-outline' },
    { resource: 'repairs', title: 'Store repairs', icon: 'build-outline' },
    { resource: 'pettyCash', title: 'Petty cash', icon: 'wallet-outline' },
  ];

  const logout = () => {
    Alert.alert('Sign out?', 'You will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          sessionToken = '';
          try {
            await fetch(`${API_URL}/auth/logout`, { method: 'POST' });
          } catch {}
          await signOut(auth);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.tabPage} edges={['top']}>
      <View style={styles.toolbar}>
        <Text style={styles.screenTitle}>More</Text>
      </View>
      <ScrollView contentContainerStyle={styles.pageContent}>
        <Card>
          <Text style={styles.sectionTitle}>Workspace</Text>
          {options.map((option) => (
            <Pressable
              key={option.resource}
              style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: '#f8fafc' }]}
              onPress={() => navigation.getParent()?.navigate('Resource', { resource: option.resource })}
            >
              <View style={styles.rowIcon}><Ionicons name={option.icon} size={20} color={colors.blue} /></View>
              <Text style={styles.menuText}>{option.title}</Text>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Pressable>
          ))}
        </Card>
        <Card style={{ marginTop: 16 }}>
          <View style={styles.profileRow}>
            <View style={styles.profileAvatar}>
              <Text style={styles.profileInitial}>{String(user?.displayName || user?.email || 'U').charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{user?.displayName || 'Service Centre User'}</Text>
              <Text style={styles.rowMeta}>{user?.email}</Text>
            </View>
          </View>
        </Card>
        <Pressable style={styles.logoutButton} onPress={logout}>
          <Ionicons name="log-out-outline" size={20} color={colors.danger} />
          <Text style={styles.logoutText}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function Tabs({ user }) {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.blue,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          height: Platform.OS === 'ios' ? 84 : 68,
          paddingTop: 6,
          paddingBottom: Platform.OS === 'ios' ? 22 : 8,
          borderTopColor: colors.border,
        },
        tabBarIcon: ({ color, size, focused }) => {
          const icons = {
            Dashboard: focused ? 'grid' : 'grid-outline',
            Records: focused ? 'clipboard' : 'clipboard-outline',
            Calls: focused ? 'call' : 'call-outline',
            More: focused ? 'menu' : 'menu-outline',
          };
          return <Ionicons name={icons[route.name]} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Dashboard">{() => <DashboardScreen user={user} />}</Tab.Screen>
      <Tab.Screen name="Records">{() => <RecordsScreen user={user} />}</Tab.Screen>
      <Tab.Screen name="Calls">{() => <CallsScreen user={user} />}</Tab.Screen>
      <Tab.Screen name="More">
        {(props) => <MoreScreen {...props} user={user} />}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!nextUser) sessionToken = '';
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  if (!authReady) {
    return (
      <SafeAreaProvider>
        <View style={styles.center}><ActivityIndicator size="large" color={colors.blue} /></View>
        <StatusBar style="dark" />
      </SafeAreaProvider>
    );
  }

  if (!user) {
    return (
      <SafeAreaProvider>
        <AuthScreen />
        <StatusBar style="dark" />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="Tabs" options={{ headerShown: false }}>
            {() => <Tabs user={user} />}
          </Stack.Screen>
          <Stack.Screen name="Resource" options={({ route }) => ({ title: resourceConfigs[route.params.resource]?.title || 'Workspace' })}>
            {(props) => <ResourceScreen {...props} user={user} />}
          </Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  authPage: { flex: 1, backgroundColor: colors.background },
  authContent: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 20 },
  brandIcon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 18,
  },
  eyebrow: { textAlign: 'center', color: colors.blue, fontWeight: '800', letterSpacing: 1.5, marginBottom: 8 },
  authTitle: { textAlign: 'center', fontSize: 30, lineHeight: 36, fontWeight: '800', color: colors.text },
  authSubtitle: { textAlign: 'center', color: colors.muted, marginTop: 8, marginBottom: 24, fontSize: 15 },
  page: { flex: 1, backgroundColor: colors.background },
  tabPage: { flex: 1, backgroundColor: colors.background },
  pageContent: { padding: 16, paddingBottom: 32 },
  listContent: { paddingHorizontal: 16, paddingBottom: 32 },
  screenTitle: { fontSize: 26, fontWeight: '800', color: colors.text },
  toolbar: { height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    ...Platform.select({
      ios: { shadowColor: '#0f172a', shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
      android: { elevation: 2 },
    }),
  },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 16 },
  statCard: { width: '48.5%', minHeight: 112, justifyContent: 'center' },
  statNumber: { fontSize: 32, fontWeight: '800', color: colors.navy },
  statLabel: { color: colors.muted, marginTop: 4, fontWeight: '600' },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: 10 },
  listRow: { flexDirection: 'row', alignItems: 'center', minHeight: 66, borderTopWidth: 1, borderTopColor: colors.border },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  rowMeta: { color: colors.muted, marginTop: 3, fontSize: 13 },
  statusText: { color: colors.blue, fontSize: 12, fontWeight: '700', maxWidth: 92, textAlign: 'right' },
  searchWrap: {
    height: 46,
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    flexDirection: 'row',
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, height: '100%', paddingHorizontal: 8, color: colors.text },
  recordCard: { marginBottom: 10, padding: 14 },
  recordTop: { flexDirection: 'row', alignItems: 'center' },
  issueText: { color: colors.muted, marginTop: 8, lineHeight: 20 },
  statusPill: { alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#fef3c7', color: '#92400e', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12, fontWeight: '800', overflow: 'hidden' },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
  emptyText: { color: colors.muted, marginTop: 10 },
  modalPage: { flex: 1, backgroundColor: colors.background },
  modalHeader: { height: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  modalTitle: { fontSize: 20, fontWeight: '800', color: colors.text },
  formContent: { padding: 16, paddingBottom: 40 },
  fieldLabel: { color: colors.text, fontWeight: '700', marginBottom: 7, marginTop: 12 },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 16,
    marginBottom: 8,
  },
  multiline: { height: 92, paddingTop: 12, textAlignVertical: 'top' },
  primaryButton: { height: 52, borderRadius: 12, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  textButton: { height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  textButtonText: { color: colors.blue, fontWeight: '700' },
  errorText: { color: colors.danger, backgroundColor: '#fef2f2', borderRadius: 8, padding: 10, marginBottom: 4 },
  segment: { flexDirection: 'row', backgroundColor: '#e2e8f0', borderRadius: 12, padding: 4 },
  segmentButton: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  segmentButtonActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.muted, fontWeight: '700' },
  segmentTextActive: { color: colors.blue },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, height: 38, justifyContent: 'center', backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.muted, fontWeight: '700', fontSize: 12 },
  chipTextActive: { color: '#fff' },
  smallButton: { backgroundColor: colors.navy, borderRadius: 8, paddingHorizontal: 10, height: 34, justifyContent: 'center' },
  smallButtonText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  menuRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border },
  menuText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  profileRow: { flexDirection: 'row', alignItems: 'center' },
  profileAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  profileInitial: { color: '#fff', fontSize: 18, fontWeight: '800' },
  logoutButton: { height: 52, borderRadius: 12, borderWidth: 1, borderColor: '#fecaca', backgroundColor: '#fff', marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  logoutText: { color: colors.danger, fontWeight: '800' },
});
