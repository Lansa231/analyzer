@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package lk.wellala.portal

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

private val batches = listOf("2027 A/L", "2028 A/L")

private fun Repository.merge(col: String, id: String, data: JSONObject) {
    call("op" to "set", "col" to col, "id" to id, "data" to data, "merge" to true)
}

@Composable
private fun Choice(options: List<String>, selected: String, pick: (String) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { FilterChip(it == selected, { pick(it) }, label = { Text(it) }) }
    }
}

@Composable
private fun Field(label: String, value: String, change: (String) -> Unit) =
    OutlinedTextField(value, change, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true)

@Composable
fun NewPaper(repo: Repository, onChanged: () -> Unit) {
    val task = rememberTask()
    var open by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }
    var max by remember { mutableStateOf("100") }
    var date by remember { mutableStateOf(SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())) }
    var batch by remember { mutableStateOf(batches[0]) }
    if (!open) {
        Button({ open = true }, Modifier.fillMaxWidth()) { Text("New paper") }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Field("Title", title) { title = it }
        Field("Maximum marks", max) { max = it }
        Field("Date (YYYY-MM-DD)", date) { date = it }
        Choice(batches, batch) { batch = it }
        Row {
            Button({
                task.run({
                    val top = max.toIntOrNull()?.takeIf { it > 0 } ?: error("Enter the maximum marks")
                    require(title.isNotBlank()) { "Enter a title" }
                    require(Regex("\\d{4}-\\d{2}-\\d{2}").matches(date.trim())) { "Use the date format YYYY-MM-DD" }
                    val paper = JSONObject().put("subject", "Biology").put("batch", batch).put("title", title.trim())
                        .put("date", date.trim()).put("max", top)
                        .put("published", false).put("ranksPublished", false).put("scores", JSONObject())
                    repo.merge("papers", UUID.randomUUID().toString().replace("-", "").take(20), paper)
                }) { open = false; title = ""; onChanged() }
            }, enabled = !task.busy) { Text("Create") }
            TextButton({ open = false }) { Text("Cancel") }
        }
        Text(task.message)
    }
}

@Composable
fun PaperSwitch(repo: Repository, paper: JSONObject, field: String, label: String, onChanged: () -> Unit) {
    val task = rememberTask()
    var on by remember(paper) { mutableStateOf(paper.optBoolean(field)) }
    var confirm by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(task.message.ifEmpty { label }, Modifier.weight(1f))
        Switch(on, { confirm = true }, enabled = !task.busy)
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text(paper.optString("title")) },
        text = { Text("Turn ${if (on) "off" else "on"} \"$label\"?") },
        confirmButton = {
            TextButton({
                confirm = false
                val next = !on
                task.run({ repo.merge("papers", paper.getString("id"), JSONObject().put(field, next)) }) { on = next; onChanged() }
            }) { Text("Yes") }
        },
        dismissButton = { TextButton({ confirm = false }) { Text("No") } })
}

/** Developer: edit registered and not-yet-signed-up students. */
@Composable
fun EditStudents(repo: Repository, onChanged: () -> Unit) {
    val task = rememberTask()
    var all by remember { mutableStateOf(emptyList<Pair<String, JSONObject>>()) }
    var editing by remember { mutableStateOf<Pair<String, JSONObject>?>(null) }
    var query by remember { mutableStateOf("") }
    fun fetch() = listOf("students", "pending").flatMap { col -> repo.rows(col).map { col to it } }
    LaunchedEffect(Unit) { task.run(::fetch) { all = it } }
    val current = editing
    if (current == null) Page {
        item { Field("Name or barcode", query) { query = it } }
        item { Text(if (task.busy) "Loading…" else task.message.ifEmpty { "Tap a student to edit" }) }
        items(all.filter { (it.second.optString("fullName") + it.second.optString("barcode")).contains(query, true) }) { row ->
            val s = row.second
            ElevatedCard({ editing = row }, Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(s.optString("fullName"), style = MaterialTheme.typography.titleMedium)
                    Text("${s.optString("barcode")}  ${s.optString("center")}${if (row.first == "pending") "  · not signed up" else ""}")
                }
            }
        }
    } else {
        val (col, s) = current
        var name by remember(s) { mutableStateOf(s.optString("fullName")) }
        var school by remember(s) { mutableStateOf(s.optString("school")) }
        var center by remember(s) { mutableStateOf(s.optString("center")) }
        var batch by remember(s) { mutableStateOf(s.optString("batch").ifEmpty { batches[0] }) }
        BackHandler { editing = null }
        Page {
            item { Field("Full name", name) { name = it } }
            item { Field("School", school) { school = it } }
            item { Text("Center"); Choice(all.map { it.second.optString("center") }.filter { it.isNotEmpty() }.distinct().sorted(), center) { center = it } }
            item { Text("Batch"); Choice(batches, batch) { batch = it } }
            item {
                Button({
                    task.run({
                        require(name.trim().length >= 3) { "Enter the full name" }
                        repo.merge(col, s.getString("id"), JSONObject().put("fullName", name.trim())
                            .put("school", school.trim()).put("center", center).put("batch", batch))
                        fetch()
                    }) { all = it; editing = null; onChanged() }
                }, Modifier.fillMaxWidth(), enabled = !task.busy) { Text("Save") }
                TextButton({ editing = null }) { Text("Cancel") }
                Text(task.message)
            }
        }
    }
}
