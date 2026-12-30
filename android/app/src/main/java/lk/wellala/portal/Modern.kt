@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package lk.wellala.portal

import androidx.compose.animation.core.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject

val LocalMode = staticCompositionLocalOf<Pair<String, () -> Unit>> { "auto" to {} }
private val gradient = Brush.linearGradient(listOf(Color(0xFF0B5D3B), Color(0xFF1B9C5A), Color(0xFF38B2AC)))

@Composable
fun AppTheme(mode: String, content: @Composable () -> Unit) {
    val dark = mode == "dark" || (mode == "auto" && isSystemInDarkTheme())
    MaterialTheme(if (dark) darkColorScheme(primary = Color(0xFF81C995)) else lightColorScheme(primary = Color(0xFF1B7F4B)),
        content = content)
}

@Composable
fun GradientBar() {
    val (mode, next) = LocalMode.current
    Row(Modifier.fillMaxWidth().background(gradient).statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text("S.K. Wellala", Modifier.weight(1f), color = Color.White, style = MaterialTheme.typography.titleLarge)
        TextButton(next) { Text(mode.replaceFirstChar { it.uppercase() } + " mode", color = Color.White) }
    }
}

@Composable
fun Hero(data: Data) {
    var target by remember { mutableIntStateOf(0) }
    LaunchedEffect(data) {
        target = if (data.role != "students") data.students.size
            else if (data.results.isEmpty()) 0 else (data.results.map { it.percent }.average() * 100).toInt()
    }
    val shown by animateIntAsState(target, tween(1200), label = "count")
    Column(Modifier.fillMaxWidth().background(gradient, RoundedCornerShape(24.dp)).padding(20.dp)) {
        Text("Hello, ${data.me.optString("fullName", "Developer")}", color = Color.White, style = MaterialTheme.typography.titleMedium)
        Text(if (data.role == "students") "$shown%" else "$shown", color = Color.White, style = MaterialTheme.typography.displayMedium)
        Text(if (data.role == "students") "your average" else "students", color = Color.White)
    }
}

@Composable
fun AnimatedBar(value: Float) {
    var target by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(value) { target = value }
    val shown by animateFloatAsState(target, tween(900), label = "bar")
    LinearProgressIndicator({ shown }, Modifier.fillMaxWidth().height(8.dp))
}

@Composable
fun Splash() {
    val pulse by rememberInfiniteTransition(label = "splash")
        .animateFloat(0.85f, 1.1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "pulse")
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Image(painterResource(R.drawable.ic), null, Modifier.size(120.dp).scale(pulse))
    }
}

@Composable
fun Ranks(repo: Repository, data: Data) {
    val task = rememberTask()
    var ranks by remember { mutableStateOf<JSONObject?>(null) }
    LaunchedEffect(Unit) { task.run({ repo.call("op" to "myranks").getJSONObject("ranks") }) { ranks = it } }
    Page {
        item { Text(if (task.busy) "Loading…" else task.message.ifEmpty { "Published ranks (top 150; online classes ranked separately)" }) }
        items(data.papers.filter { (ranks?.optInt(it.optString("id")) ?: 0) > 0 }) {
            Info(it.optString("title"), "Rank #${ranks!!.optInt(it.optString("id"))}")
        }
    }
}

@Composable
fun Attendance(repo: Repository, data: Data) {
    val context = LocalContext.current
    val task = rememberTask()
    var paper by remember { mutableStateOf<JSONObject?>(null) }
    var barcode by remember { mutableStateOf("") }
    var done by remember { mutableStateOf("") }
    fun save(p: JSONObject) = task.run({ repo.markPresent(p, barcode.trim(), data) }) { done = it; barcode = "" }
    Page {
        val p = paper
        if (p == null) {
            item { Text("Choose a paper", style = MaterialTheme.typography.titleLarge) }
            items(data.papers) { OutlinedButton({ paper = it }, Modifier.fillMaxWidth()) { Text("${it.optString("title")}  ${it.optString("batch")}") } }
        } else {
            item {
                TextButton({ paper = null; done = "" }) { Text("← ${p.optString("title")}") }
                OutlinedTextField(barcode, { barcode = it.uppercase() }, Modifier.fillMaxWidth(), label = { Text("Barcode") }, singleLine = true)
                Button({
                    GmsBarcodeScanning.getClient(context).startScan()
                        .addOnSuccessListener { barcode = it.rawValue.orEmpty().trim().uppercase(); save(p) }
                        .addOnFailureListener { task.message = "Scanner unavailable: ${it.message}" }
                }, Modifier.fillMaxWidth()) { Text("Scan and mark present") }
                OutlinedButton({ save(p) }, Modifier.fillMaxWidth(), enabled = !task.busy && barcode.isNotBlank()) { Text("Mark typed barcode") }
                Text(if (task.busy) "Saving…" else task.message.ifEmpty { done })
            }
        }
    }
}

@Composable
fun Approvals(repo: Repository) {
    val task = rememberTask()
    var waiting by remember { mutableStateOf(emptyList<Pair<String, JSONObject>>()) }
    fun fetch() = listOf("students", "teachers", "examiners")
        .flatMap { col -> repo.rows(col).filter { !it.optBoolean("verified") }.map { col to it } }
    LaunchedEffect(Unit) { task.run(::fetch) { waiting = it } }
    Page {
        item { Text(if (task.busy) "Loading…" else task.message.ifEmpty { "${waiting.size} waiting for approval" }) }
        items(waiting) { (col, person) ->
            Info("${person.optString("fullName")} (${col.dropLast(1)})", "${person.optString("center")}  ${person.optString("barcode")}")
            Button({
                task.run({
                    repo.call("op" to "set", "col" to col, "id" to person.getString("id"), "data" to JSONObject().put("verified", true), "merge" to true)
                    fetch()
                }) { waiting = it }
            }, enabled = !task.busy) { Text("Approve") }
        }
    }
}
