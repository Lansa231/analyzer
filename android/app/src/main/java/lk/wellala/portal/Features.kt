package lk.wellala.portal

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

/** One background job at a time, with its error message. */
class Task(private val scope: CoroutineScope) {
    var busy by mutableStateOf(false)
    var message by mutableStateOf("")
    fun <T> run(work: () -> T, done: (T) -> Unit) {
        if (busy) return
        busy = true
        message = ""
        scope.launch {
            try {
                val result = withContext(Dispatchers.IO) { work() }
                busy = false // so the next step can start a new job
                done(result)
            }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { busy = false; message = e.message ?: "Something went wrong" }
        }
    }
}

@Composable
fun rememberTask(): Task {
    val scope = rememberCoroutineScope()
    return remember { Task(scope) }
}

private fun JSONArray.objects() = List(length()) { getJSONObject(it) }

@Composable
fun Papers(repo: Repository, data: Data, onChanged: () -> Unit) {
    var open by remember { mutableStateOf<JSONObject?>(null) }
    val paper = open
    if (paper == null) Page {
        if (data.role == "admins") item { NewPaper(repo, onChanged) }
        items(data.papers.filter { data.role != "examiners" || it.optBoolean("published") }) { p ->
            ElevatedCard({ open = p }, Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(p.optString("title"), style = MaterialTheme.typography.titleMedium)
                    Text("${p.optString("batch")}  ${p.optString("date")}")
                    if (data.role == "admins") {
                        PaperSwitch(repo, p, "published", "Marks published", onChanged)
                        PaperSwitch(repo, p, "ranksPublished", "Ranks released", onChanged)
                    }
                }
            }
        }
    } else {
        BackHandler { open = null }
        PaperMarks(repo, data, paper)
    }
}

@Composable
private fun PaperMarks(repo: Repository, data: Data, paper: JSONObject) {
    val context = LocalContext.current
    val task = rememberTask()
    val loader = rememberTask()
    var barcode by remember { mutableStateOf("") }
    var mark by remember { mutableStateOf("") }
    var center by remember { mutableStateOf("") }
    var saved by remember { mutableStateOf("") }
    var marks by remember { mutableStateOf(emptyList<JSONObject>()) }
    fun reload() = loader.run({ repo.marksFor(paper.getString("id"), data.role, data.me.optString("center")) }) { marks = it }
    LaunchedEffect(Unit) { reload() }
    Page {
        item { Text(paper.optString("title"), style = MaterialTheme.typography.headlineSmall) }
        if (data.role == "admins") {
            item {
                OutlinedTextField(barcode, { barcode = it.uppercase() }, Modifier.fillMaxWidth(), label = { Text("Barcode") }, singleLine = true)
                OutlinedButton({
                    GmsBarcodeScanning.getClient(context).startScan()
                        .addOnSuccessListener { barcode = it.rawValue.orEmpty().trim().uppercase() }
                        .addOnFailureListener { task.message = "Scanner unavailable: ${it.message}" }
                }) { Text("Scan with camera") }
                OutlinedTextField(mark, { mark = it }, Modifier.fillMaxWidth(), label = { Text("Marks / ${paper.optDouble("max", 100.0)}") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true)
                OutlinedTextField(center, { center = it }, Modifier.fillMaxWidth(), label = { Text("Center (blank = registered)") }, singleLine = true)
                Button({
                    saved = ""
                    task.run({ repo.saveMark(paper, barcode.trim(), mark.toDoubleOrNull() ?: error("Enter the mark"), center.trim()) }) {
                        saved = it; barcode = ""; mark = ""; reload()
                    }
                }, Modifier.fillMaxWidth(), enabled = !task.busy && barcode.isNotBlank()) { Text(if (task.busy) "Saving…" else "Save mark") }
                Text(task.message.ifEmpty { saved })
            }
        }
        item { Text(if (loader.busy) "Loading…" else loader.message.ifEmpty { "${marks.size} marks" }) }
        items(marks.sortedByDescending { it.optDouble("mark") }) {
            Info(it.optString("name").ifEmpty { it.optString("nic") }, it.optString("mark"))
        }
    }
}

/** uid is null for a student's own chat; developers pass the student's id. */
@Composable
fun Chat(repo: Repository, uid: String?) {
    val task = rememberTask()
    var messages by remember { mutableStateOf(emptyList<JSONObject>()) }
    var text by remember { mutableStateOf("") }
    fun args(op: String) = listOfNotNull("op" to op, uid?.let { "uid" to it }).toTypedArray<Pair<String, Any>>()
    fun load() = task.run({ repo.call(*args("chat_list")).getJSONArray("messages").objects() }) { messages = it }
    LaunchedEffect(uid) { load() }
    Page {
        items(messages) { Info(if (it.optString("from") == "d") "Developer" else "Student", it.optString("text")) }
        item {
            OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), label = { Text(if (uid == null) "Ask about a paper" else "Reply") })
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({
                    val body = text.trim()
                    task.run({
                        repo.call(*args("chat_send"), "text" to body)
                        repo.call(*args("chat_list")).getJSONArray("messages").objects()
                    }) { messages = it; text = "" }
                }, enabled = !task.busy && text.isNotBlank()) { Text("Send") }
                TextButton({ load() }) { Text("Refresh") }
            }
            Text(task.message)
        }
    }
}

@Composable
fun Inbox(repo: Repository) {
    val task = rememberTask()
    var inbox by remember { mutableStateOf<JSONObject?>(null) }
    var open by remember { mutableStateOf<String?>(null) }
    fun load() = task.run({ repo.call("op" to "inbox") }) { inbox = it }
    val uid = open
    if (uid != null) {
        BackHandler { open = null }
        Chat(repo, uid)
        return
    }
    LaunchedEffect(Unit) { load() }
    val notices = inbox?.getJSONArray("notices")?.objects().orEmpty()
    val threads = inbox?.getJSONArray("threads")?.objects().orEmpty()
    Page {
        item { Text(if (task.busy) "Loading…" else task.message.ifEmpty { "${notices.size} notifications, ${threads.size} chats" }) }
        items(notices) { n ->
            Info("${n.optString("name")} pressed Cancel", "${n.optString("title")}: ${n.optString("markCenter")} (registered ${n.optString("registered")})")
            TextButton({ task.run({ repo.call("op" to "notice_done", "id" to n.optString("id")) }) { load() } }) { Text("Dismiss") }
        }
        items(threads) { t ->
            ElevatedCard({ open = t.optString("uid") }, Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text("${t.optString("name")}  (${t.optInt("unread")} new)", style = MaterialTheme.typography.titleMedium)
                    Text(t.optString("last"))
                }
            }
        }
    }
}
