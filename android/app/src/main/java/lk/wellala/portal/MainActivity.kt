@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package lk.wellala.portal

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.*

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val prefs = remember { getSharedPreferences("ui", MODE_PRIVATE) }
            var mode by remember { mutableStateOf(prefs.getString("mode", "auto")!!) }
            AppTheme(mode) {
                CompositionLocalProvider(LocalMode provides (mode to {
                    mode = when (mode) { "auto" -> "light"; "light" -> "dark"; else -> "auto" }
                    prefs.edit().putString("mode", mode).apply()
                })) { Surface(Modifier.fillMaxSize()) { App() } }
            }
        }
    }
}

@Composable
fun App(vm: MainViewModel = viewModel()) {
    val s by vm.state.collectAsState()
    when {
        !s.signedIn -> {
            var joining by rememberSaveable { mutableStateOf(false) }
            if (joining) Register(s, vm) { joining = false } else Login(s, vm) { joining = true }
        }
        s.data == null -> Column(Modifier.safeDrawingPadding().padding(24.dp)) {
            if (s.busy) Splash()
            else {
                Text(s.message ?: "Could not load")
                Button(vm::refresh) { Text("Try again") }
                TextButton(vm::logout) { Text("Log out") }
            }
        }
        else -> Home(s, s.data!!, vm)
    }
}

@Composable
fun Login(s: UiState, vm: MainViewModel, join: () -> Unit) {
    var id by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(Modifier.safeDrawingPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("S.K. Wellala Biology", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
        OutlinedTextField(id, { id = it }, Modifier.fillMaxWidth(), label = { Text("Email, NIC or barcode") }, singleLine = true)
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation())
        Button({ vm.login(id, password) }, Modifier.fillMaxWidth(), enabled = !s.busy) { Text(if (s.busy) "Please wait…" else "Log in") }
        TextButton({ vm.reset(id) }) { Text("Forgot password?") }
        OutlinedButton(join, Modifier.fillMaxWidth()) { Text("New student? Create account") }
        s.message?.let { Text(it) }
    }
}

@Composable
fun Home(s: UiState, data: Data, vm: MainViewModel) {
    val student = data.role == "students"
    val nav = rememberNavController()
    val route = nav.currentBackStackEntryAsState().value?.destination?.route ?: "home"
    val tabs = buildList {
        add("home" to Icons.Filled.Home)
        if (student) { add("results" to Icons.Filled.List); add("ask" to Icons.Filled.Email) }
        else { add("papers" to Icons.Filled.Edit); add("students" to Icons.Filled.List) }
        if (student) add("ranks" to Icons.Filled.Star)
        if (data.role == "admins" || data.role == "teachers") add("attend" to Icons.Filled.CheckCircle)
        if (data.role == "admins") add("inbox" to Icons.Filled.Email)
        add("profile" to Icons.Filled.Person)
    }
    Scaffold(
        topBar = { GradientBar() },
        bottomBar = {
            NavigationBar {
                tabs.forEach { (name, icon) ->
                    NavigationBarItem(route == name, { nav.navigate(name) { popUpTo("home"); launchSingleTop = true } },
                        { Icon(icon, null) }, label = { Text(name.replaceFirstChar { it.uppercase() }) })
                }
            }
        }
    ) { pad ->
        PullToRefreshBox(s.busy, vm::refresh, Modifier.padding(pad).fillMaxSize()) {
            NavHost(nav, "home",
                enterTransition = { fadeIn(tween(350)) + slideInVertically(tween(350)) { it / 10 } },
                exitTransition = { fadeOut(tween(200)) }) {
                composable("ranks") { Ranks(vm.repo, data) }
                composable("attend") { Attendance(vm.repo, data) }
                composable("approve") { Approvals(vm.repo) }
                composable("payments") { Payments(vm.repo, data) }
                composable("home") {
                    Page {
                        item { Hero(data) }
                        if (data.role == "admins") item { Button({ nav.navigate("approve") }, Modifier.fillMaxWidth()) { Text("Approve new accounts") } }
                        if (data.role == "admins") item { OutlinedButton({ nav.navigate("payments") }, Modifier.fillMaxWidth()) { Text("Payments") } }
                        s.message?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
                        if (student) {
                            val r = data.results
                            item { Info("Released papers", "${r.size}") }
                            if (r.isNotEmpty()) {
                                item { Info("Average", "${(r.map { it.percent }.average() * 100).toInt()}%") }
                                item { ResultCard(r.first()) }
                            } else item { Text("No released marks yet") }
                        } else {
                            item { Info("Students", "${data.students.size}") }
                            item { Info("Center", data.me.optString("center", "All centers")) }
                        }
                    }
                }
                composable("ask") { Chat(vm.repo, null) }
                composable("papers") { Papers(vm.repo, data, vm::refresh) }
                composable("inbox") { Inbox(vm.repo) }
                composable("results") { Page { items(data.results) { ResultCard(it) } } }
                composable("students") {
                    if (data.role == "admins") { EditStudents(vm.repo, vm::refresh); return@composable }
                    var q by rememberSaveable { mutableStateOf("") }
                    Page {
                        item { OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth(), label = { Text("Name or barcode") }) }
                        items(data.students.filter { (it.optString("fullName") + it.optString("barcode")).contains(q, true) }) {
                            Info(it.optString("fullName"), "${it.optString("barcode")} · ${it.optString("batch")}")
                        }
                    }
                }
                composable("profile") {
                    Page {
                        listOf("fullName", "barcode", "batch", "center", "school", "mobile", "email").filter { data.me.has(it) }
                            .forEach { key -> item { Info(key, data.me.optString(key)) } }
                        item { Button(vm::logout) { Text("Log out") } }
                    }
                }
            }
        }
    }
}

@Composable
fun Page(content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit) =
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)

@Composable
fun Info(label: String, value: String) = ElevatedCard(Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium)
        Text(value, style = MaterialTheme.typography.titleLarge)
    }
}

@Composable
fun ResultCard(r: Result) = ElevatedCard(Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("${r.title}  ${r.date}")
        Text("${r.mark} / ${r.max}", style = MaterialTheme.typography.headlineSmall)
        AnimatedBar(r.percent)
    }
}
