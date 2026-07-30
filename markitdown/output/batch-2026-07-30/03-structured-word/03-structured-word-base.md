Godot Engine

Sviluppo di un gioco RPG 2.5D in C#

Prof. GENNARO MALAFRONTE

Sommario

[RPG Game 4](#_Toc167209142)

[Godot 4](#_Toc167209143)

[Risorse 4](#_Toc167209144)

[Godot Engine 4](#_Toc167209145)

[.NET SDK 4](#_Toc167209146)

[Libro dell’autore del progetto demo 4](#_Toc167209147)

[Sito web con il codice del progetto demo 4](#_Toc167209148)

[Assets del progetto demo 4](#_Toc167209149)

[Link per SVG 4](#_Toc167209150)

[Assets per Godot 4](#_Toc167209151)

[Configurazione del primo progetto 5](#_Toc167209152)

[Creazione del progetto 5](#_Toc167209153)

[Installazione degli assets 5](#_Toc167209154)

[Cambiamento dell’Icona del progetto 5](#_Toc167209155)

[Creazione della prima nella scena 5](#_Toc167209156)

[Creazione del primo Nodo (Sprite3D) 6](#_Toc167209157)

# RPG Game

I giochi di ruolo (GDR), in inglese Role Playing Game (RPG), sono un genere ludico in cui i giocatori gestiscono o interpretano un proprio personaggio all'interno di un mondo immaginario.

<https://it.wikipedia.org/wiki/Gioco_di_ruolo>

# Godot

## Risorse

### Godot Engine

Sito di Godot Engine: <https://godotengine.org/>

<https://godotengine.org/download/windows/>

Occorre scaricare la versione di Godot Engine per .NET. Una volta fatto il download del file compresso occorre scompattarlo in una cartella locale e avviare la versione mono\_win64.exe.

### .NET SDK

<https://dotnet.microsoft.com/en-us/download> (se si è installato Visual Studio .NET SDK è già installato e non occorre installare manualmente l’SDK di .NET)

### Libro dell’autore del progetto demo

<https://luisramirez.gitbook.io/godot-2.5d-rpg-course>

### Sito web con il codice del progetto demo

<https://gitlab.com/GameDevTV/godot-action-rpg/Dungeon-RPG>

### Assets del progetto demo

Scaricare il file Assets.zip dalla cartella Materiale del corso/Godot

Oppure, in alternativa dal link del libro dell’autore:

<https://luisramirez.gitbook.io/godot-2.5d-rpg-course/section-1-introduction-and-setup>

### Link per SVG

<https://www.svgrepo.com/svg/303721/adventure-map>

<https://www.svgrepo.com/collection/role-playing-game/>

### Assets per Godot

Al seguente link si trovano tantissimi assets gratuiti per Godot.

<https://itch.io/game-assets/free/tag-godot>

### Guide Per Godot

<https://kidscancode.org/godot_recipes/4.x/g101/index.html>

#### Editor e key bindings

<https://docs.godotengine.org/en/stable/tutorials/3d/introduction_to_3d.html>

<https://kidscancode.org/godot_recipes/4.x/g101/3d/101_3d_01/index.html>

<https://docs.godotengine.org/en/stable/tutorials/editor/default_key_mapping.html>

## Configurazione del primo progetto

### Creazione del progetto

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

### Installazione degli assets

Scarichiamo la cartella Assets.zip da Teams e scompattiamola all’interno della cartella del progetto

### Cambiamento dell’Icona del progetto

<https://luisramirez.gitbook.io/godot-2.5d-rpg-course/section-1-introduction-and-setup#changing-the-icon>

## Player Movement

### Creazione della prima nella scena

<https://docs.godotengine.org/en/stable/getting_started/introduction/key_concepts_overview.html#scenes>

Aggiungiamo un oggetto di tipo CharacterBody3D:

<https://luisramirez.gitbook.io/godot-2.5d-rpg-course/section-2-player-movement#adding-player-animations>

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Salviamo la scena con Ctrl+S e strutturiamo il progetto con una struttura di cartelle consistente. Usiamo il PascalCase per definire gli oggetti e lo snake\_case per i file di Godot.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

### Creazione del primo Nodo (Sprite3D)

<https://docs.godotengine.org/en/stable/getting_started/introduction/key_concepts_overview.html#nodes>

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Uno SpriteNode è un oggetto che si focalizza sul rendering di un’immagine, mentre un Character node (una scena) si focalizza sulla fisica dell’oggetto.

Aggiungiamo anche un AnimationPlayer alla scena Player

Aggiungiamo l’immagine di default allo Sprite3D prendendo la prima immagine da Assets/Sprites/Characters/Player/Idle Blinking e assegniamola alla Texture dello Sprite3D (trascinandola)

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Creiamo una nuova animazione

![A screen shot of a computer  Description automatically generated](data:image/png;base64...)

Chiamiamo l’animazione **Idle**

Impostiamo l’unità di misura delle animazioni in FPS al posto di secondi. In questa demo tutte le animazioni dureranno esattamente 1 secondo.

Le immagini per Idle Blinking sono 18 (da 0 a 17) e quindi andremo a impostare esattamente 18 FPS per avere un’animazione di 1 secondo.

![A computer screen shot of a computer  Description automatically generated](data:image/png;base64...)

Clicchiamo su Add Track e poi su Property Track.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Selezioniamo Sprite3D e selezioniamo la property texture:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Ora è possibile aggiungere i frame:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

![A screen shot of a computer  Description automatically generated](data:image/png;base64...)

La scena che abbiamo creato è focalizzata sul giocatore (Player), ora creiamo una nuova scena che sarà focalizzata sull’ambiente esterno, ossia sul livello del gioco.

### Creazione di una nuova scena chiamata Main

Usiamo un Node3D per creare una scena chiamata Main

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Ctrl+S per aprire il dialog per salvare la scena:

Creiamo la cartella Levels e salviamo la scena Main in Scenes/Levels/main.tscn

### Collegamento di uno script a una Node Object

Per collegare uno script di codice a un Node Object si può usare il linguaggio GDScript oppure il linguaggio C#. In questo corso verrà usato il linguaggio C#.

**Assegniamo uno script alla scena Main**:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

Cliccando sul pulsante Create potrebbe apparire un messaggio d’errore. Questo potrebbe essere dovuto al fatto che non è stato configurato un editor per il linguaggio C# in Godot. Per risolvere l’errore occorre andare in Editor> Settings > Dotnet> e selezionare Visual Studio Code:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

### Configurazione di VS Code

In questo corso verrà usato VS Code per scrivere codice C#.

Per fare in modo che VS Code compili correttamente il codice C# assicuriamoci che siano installati i plugin:

C# Dev Kit e C#

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

Ovviamente deve essere installato anche .NET SDK, ma nel caso in cui sia stato installato Visual Studio Dovrebbe essere già installato anche l’SDK.

Il progetto si presenta come segue nell’editor:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

### Assegniamo uno script al Node Object Player

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

### Configuriamo la scena principale del gioco

Project Settings >General>Run>Scene 🡪 selezioniamo la scena Main Scene

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

### Aggiungiamo il player alla scena Main

Facciamo in modo che il Player sia un figlio della Main Scene: dal file manager selezioniamo il file player.tscn e trasciniamolo sulla Main Scene:

![](data:image/png;base64...)

Aggiustiamo la visuale sul player e poi aggiungiamo un Camera3D node al root node Main:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Aggiustiamo la visuale della camera in modo che visualizzi il player come mostrato in figura:

![A cartoon character with a mask on  Description automatically generated](data:image/png;base64...)

![A cartoon of a child  Description automatically generated](data:image/png;base64...)

### Gestione del Proxy

Prima di eseguire la build del progetto, se siamo a scuola, configuriamo il proxy in Godot: Editor Settings > Network > HTTP Proxy

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

A casa, o in generale dove non è impostato il proxy, la configurazione va cambiata, cancellando il valore dell’host.

### La prima esecuzione/build del gioco

Mandiamo in esecuzione il gioco cliccando sul pulsante Play:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

![A screenshot of a video game  Description automatically generated](data:image/png;base64...)

### Override di metodi

La documentazione delle classi di Godot si trova al link:

<https://docs.godotengine.org/en/stable/classes/index.html>

Clicchiamo su Node e poi su methods

Apriamo lo script associato al Player e facciamo l’override del metodo \_PhysicsProcess:

Per un tutorial su questa parte vedere qui:

<https://docs.godotengine.org/en/stable/tutorials/scripting/idle_and_physics_processing.html#doc-idle-and-physics-processing>

Per la documentazione delle classi relativa a questa parte vedere qui:

<https://docs.godotengine.org/en/stable/classes/class_node.html>

In particolare:

<https://docs.godotengine.org/en/stable/classes/class_node.html#class-node-private-method-physics-process>

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    public override void \_PhysicsProcess(double delta)

    {

        base.\_PhysicsProcess(delta);

    }

}

Modifichiamo il metodo in:

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    public override void \_PhysicsProcess(double delta)

    {

        GD.Print("Player physics process");

    }

}

Mandiamo in esecuzione il programma e osserviamo i messaggi di output:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Il metodo \_PhysicsProcess viene invocato ad ogni frame.

Aggiungiamo la definizione di un altro metodo per gestire l’input:

<https://docs.godotengine.org/en/stable/classes/class_node.html#class-node-private-method-input>

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    public override void \_PhysicsProcess(double delta)

    {

        GD.Print("Player physics process");

    }

    public override void \_Input(InputEvent @event)

    {

        GD.Print("Player input");

    }

}

Notiamo che, se spostiamo il mouse, oppure premiamo un tasto, viene stampato il messaggio “Player input”.

### Muovere il Player con i tasti WASD

Andiamo in Project> Project Settings >Input Map e aggiungiamo le seguenti azioni:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Stampiamo quello che viene catturato da Input.GetVector quando proviamo a digitare uno dei tasti WASD.

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    public override void \_PhysicsProcess(double delta)

    {

        //GD.Print("Player physics process");

    }

    public override void \_Input(InputEvent @event)

    {

        GD.Print(Input.GetVector("MoveLeft", "MoveRight","MoveForward","MoveBackward"));

    }

}

Facciamo alcune modifiche al codice per far muovere il Player:

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    private Vector2 direction = new();

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new Vector3(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector("MoveLeft", "MoveRight","MoveForward","MoveBackward");

    }

}

### Esportiamo alcune proprietà del Player per fare in modo che siano gestibili da Godot

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [Export] private AnimationPlayer animPlayerNode;

    private Vector2 direction = new();

    public override void \_Ready()

    {

        GD.Print(animPlayerNode.Name);

    }

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new Vector3(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector("MoveLeft", "MoveRight","MoveForward","MoveBackward");

    }

}

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Esportiamo anche lo Sprite3D

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [ExportGroup("Required Nodes")]

    [Export] private AnimationPlayer animPlayerNode;

    [Export] private Sprite3D spriteNode;

    private Vector2 direction = new();

    public override void \_Ready()

    {

        GD.Print(animPlayerNode.Name);

        GD.Print(spriteNode.Name);

    }

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new Vector3(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector("MoveLeft", "MoveRight", "MoveForward", "MoveBackward");

    }

}

Per fare in modo che i campi esportati puntino ad oggetti del gioco bisogna assegnare il loro valore mediante l’interfaccia di Godot, come mostrato di seguito.

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

### Player Animations

Riferimenti per questa parte:

<https://docs.godotengine.org/en/stable/classes/class_animationplayer.html#class-animationplayer-method-play>

<https://docs.godotengine.org/en/stable/classes/class_stringname.html#class-stringname>

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [ExportGroup("Required Nodes")]

    [Export] private AnimationPlayer animPlayerNode;

    [Export] private Sprite3D spriteNode;

    private Vector2 direction = new();

    public override void \_Ready()

    {

        animPlayerNode.Play("Idle");

    }

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new Vector3(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector("MoveLeft", "MoveRight", "MoveForward", "MoveBackward");

        if(direction == Vector2.Zero)

        {

            animPlayerNode.Play("Idle");

        }else

        {

            animPlayerNode.Play("Move");

        }

    }

}

### Introduciamo le costanti nel progetto

In Scripts\General\GameConstants.cs creiamo la classe seguente:

public class GameConstants

{

    // Animations

    public const string ANIM\_IDLE = "Idle";

    public const string ANIM\_MOVE = "Move";

    // Inputs

    public const string INPUT\_MOVE\_LEFT = "MoveLeft";

    public const string INPUT\_MOVE\_RIGHT = "MoveRight";

    public const string INPUT\_MOVE\_FORWARD = "MoveForward";

    public const string INPUT\_MOVE\_BACKWARD = "MoveBackward";

}

Con le costanti inserite la classe Player può essere riscritta come segue:

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [ExportGroup("Required Nodes")]

    [Export] private AnimationPlayer animPlayerNode;

    [Export] private Sprite3D spriteNode;

    private Vector2 direction = new();

    public override void \_Ready()

    {

        animPlayerNode.Play(GameConstants.ANIM\_IDLE);

    }

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector(

            GameConstants.INPUT\_MOVE\_LEFT, GameConstants.INPUT\_MOVE\_RIGHT,

            GameConstants.INPUT\_MOVE\_FORWARD, GameConstants.INPUT\_MOVE\_BACKWARD

        );

        if (direction == Vector2.Zero)

        {

            animPlayerNode.Play(GameConstants.ANIM\_IDLE);

        }

        else

        {

            animPlayerNode.Play(GameConstants.ANIM\_MOVE);

        }

    }

}

L’utilizzo delle costanti permette di avere il controllo del compilatore sulla definizione dei nomi, a differenza di quanto accade nel caso in cui si scrivono stringhe di testo direttamente nel codice; inoltre l’utilizzo delle costanti permette di avere in un unico punto la definizione dei termini, rendendo semplice anche l’aggiornamento del software.

### Ruotiamo il player quando va a sinistra

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [ExportGroup("Required Nodes")]

    [Export] private AnimationPlayer animPlayerNode;

    [Export] private Sprite3D spriteNode;

    private Vector2 direction = new();

    public override void \_Ready()

    {

        animPlayerNode.Play(GameConstants.ANIM\_IDLE);

    }

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

        Flip();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector(

            GameConstants.INPUT\_MOVE\_LEFT, GameConstants.INPUT\_MOVE\_RIGHT,

            GameConstants.INPUT\_MOVE\_FORWARD, GameConstants.INPUT\_MOVE\_BACKWARD

        );

        if (direction == Vector2.Zero)

        {

            animPlayerNode.Play(GameConstants.ANIM\_IDLE);

        }

        else

        {

            animPlayerNode.Play(GameConstants.ANIM\_MOVE);

        }

    }

    private void Flip()

    {

        bool isNotMovingHorizontally = Velocity.X == 0;

        if(isNotMovingHorizontally)

        {

            return;

        }

        bool isMovingLeft = Velocity.X < 0;

        spriteNode.FlipH=isMovingLeft;

    }

}

### Miglioriamo la qualità delle immagini del Player

Per rendere più definita l’immagine del personaggio Player con le seguenti impostazioni:

Player> Sprite3D>Properties>Flags> Texture Filters = Nearest.

![A black background with white text  Description automatically generated](data:image/png;base64...)

Per rendere più definite le animazioni del Player:

Selezionare le immagini delle animazioni (ctrl+shift per la selezione multipla) e selezionare nella sezione Import il parametro Compress > Mode = Lossless

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

## Macchina a stati

### Creazione di PlayerIdleState e PlayerMoveState

Aggiungiamo i due nodi PlayerIdleState e PlayerMoveState in modo che siano figli del nodo Player:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

IdleState è associato al file Scripts/Characters/Player/PlayerIdleState.cs

using Godot;

using System;

public partial class PlayerIdleState : Node

{

    public override void \_Ready()

    {

        Player characterNode = GetOwner<Player>();

        characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

    }

}

MoveState è associato al file Scripts/Characters/Player/PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : Node

{

    public override void \_Ready()

    {

        Player characterNode = GetOwner<Player>();

        characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

    }

}

### Con questa configurazione l’ultimo stato ad essere applicato al Player è quello che definisce l’animazione. Per fare in modo che l’animazione sia dipendente dallo stato del Player occorre introdurre una macchina a stati che sostanzialmente faccia due cose:

* tenga traccia dello stato corrente
* conosca i possibili stati in cui può trovarsi un oggetto

### Creazione della StateMachine

Creiamo il nodo StateMachine e associamo ad esso lo script seguente:

//Scripts/Characters/StateMachine.cs

using Godot;

using System;

public partial class StateMachine : Node

{

    [Export] private Node currentState;

    [Export] private Node[] states;

    public override void \_Ready()

    {

        currentState.Notification(5001);

    }

}

Modifichiamo anche gli script di PlayerIdleState e di PlayerMoveScript come segue:

//Scripts/Characters/Player/PlayerIdleState.cs

using Godot;

using System;

public partial class PlayerIdleState : Node

{

    public override void \_Ready()

    {

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            Player characterNode = GetOwner<Player>();

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

        }

    }

}

//Scripts/Characters/Player/PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : Node

{

    public override void \_Ready()

    {

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            Player characterNode = GetOwner<Player>();

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

        }

    }

}

Assegniamo i valori iniziali e l’elenco dei possibili valori alla macchina a stati dalla GUI di Godot:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

La StateMachine comunica con i nodi PlayerIdleState e PlayerMoveState mediante il meccanismo delle notifiche:

<https://docs.godotengine.org/en/stable/tutorials/best_practices/godot_notifications.html>

Con il codice appena scritto quando la StateMachine esegue il metodo \_Ready invia una notifica ai nodi PlayerIdleState e PlayerMoveState. Il risultato è che comunque il Player si trova in un unico stato (l’ultimo applicato).

### Transizioni di stato

Per gestire la transizione di stato del Player da uno stato ad un altro conviene applicare la seguente logica:

Un oggetto di tipo StateMachine conosce lo stato corrente e i possibili stati nei quali può trovarsi; inoltre dispone di un metodo che permette di effettuare la transizione da uno stato ad un altro. Rappresentando con un tipo diverso ognuno dei possibili stati in cui può trovarsi la StateMachine, il metodo SwitchState può utilizzare i Generics per processare in nuovo stato in cui portare la StateMachine.

Come definire la condizione per cambiare stato? Quando viene premuto un tasto WASD il metodo \_Input aggiorna la direction del Player e conseguentemente viene variata la Velocity con il metodo \_PhysicsProcess. Sembra logico quindi mettere un controllo all’interno del metodo \_PhysicsProcess per verificare se la StateMachine debba cambiare stato.

Riorganizziamo il codice della classe Player come segue:

// Scripts/Characters/Player/Player.cs

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [ExportGroup("Required Nodes")]

    [Export] public AnimationPlayer animPlayerNode;

    [Export] public Sprite3D spriteNode;

    [Export] public StateMachine stateMachineNode;

    public Vector2 direction = new();

    public override void \_PhysicsProcess(double delta)

    {

        Velocity = new(direction.X, 0, direction.Y);

        Velocity \*= 5;

        MoveAndSlide();

        Flip();

    }

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector(

            GameConstants.INPUT\_MOVE\_LEFT, GameConstants.INPUT\_MOVE\_RIGHT,

            GameConstants.INPUT\_MOVE\_FORWARD, GameConstants.INPUT\_MOVE\_BACKWARD

        );

    }

    private void Flip()

    {

        bool isNotMovingHorizontally = Velocity.X == 0;

        if (isNotMovingHorizontally) { return; }

        bool isMovingLeft = Velocity.X < 0;

        spriteNode.FlipH = isMovingLeft;

    }

}

Assegniamo al campo stateMachineNode un oggetto di tipo StateMachine tramite la GUI di Godot:

![A screenshot of a computer menu  Description automatically generated](data:image/png;base64...)

Il codice degli script è ora:

//Scripts/Characters/StateMachine.cs

using Godot;

using System;

public partial class StateMachine : Node

{

    [Export] private Node currentState;

    [Export] private Node[] states;

    public override void \_Ready()

    {

        currentState.Notification(5001);

    }

    public void SwitchState<T>()

    {

        Node newState = null;

        foreach(Node state in states)

        {

            if(state is T)

            {

                newState = state;

            }

        }

        if(newState == null){ return; }

        currentState = newState;

        currentState.Notification(5001);

    }

}

Si noti che, quando avviene il cambio di stato il metodo SwitchState esegue il metodo Notification su campo currentState, passando il parametro 5001.

Notification(what): *Sends the given what notification to all classes inherited by the object, triggering calls to GodotObject.\_Notification(int), starting from the highest ancestor (the GodotObject class) and going down to the object's script.*

Se currentState è di tipo PlayerIdleState verrà eseguito il metodo \_Notification di PlayerIdelState e quindi verrà eseguita l’animazione ANIM\_IDLE.

Se currentState è di tipo PlayerMoveState verrà eseguito il metodo \_Notification di PlayerMoveState e quindi verrà eseguita l’animazione ANIM\_MOVE.

//Scripts/Characters/Player/PlayerIdleState.cs

using Godot;

using System;

public partial class PlayerIdleState : Node

{

   private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

    }

    public override void \_PhysicsProcess(double delta)

    {

        if(characterNode.direction != Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerMoveState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

        }

    }

}

//Scripts/Characters/Player/PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : Node

{

    private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

    }

    public override void \_PhysicsProcess(double delta)

    {

        if(characterNode.direction == Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

        }

    }

}

### Disabilitare i nodi non attivi

La macchina a stati realizzata al paragrafo precedente funziona, ma ha un problema: gli stati IdleState e MoveState sono sempre attivi. Questo comporta uno spreco di risorse. Si può vedere questo aspetto mettendo una stampa nel metodo \_PhysicsProcess di PlayerIdleState e di PlayerMoveState:

in PlayerIdleState:

public override void \_PhysicsProcess(double delta)

    {

        GD.Print("Idle state physics is active");

        if (characterNode.direction != Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerMoveState>();

        }

    }

In PlayerMoveState:

public override void \_PhysicsProcess(double delta)

    {

        GD.Print("Move State physics is active");

        if(characterNode.direction == Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

        }

    }

Mandando in esecuzione il programma vedremo che verranno stampati entrambi i messaggi, sia quando il Player si muove che, quando rimane disabilitato (Disabled).

Per ovviare a questo problema si può sviluppare il codice in modo tale che ciascuno stato (PlayerIdleState, PlayerMoveState, etc.), quando viene eseguito il metodo \_Ready viene immediatamente posto in uno stato “physiscs disabled” e successivamente, quando viene invocato il metodo \_Notification si verifica se bisogna passare da uno stato “physics disabled” ad uno stato “physics enabled” o viceversa. Occorre dunque gestire due tipi di notifiche: una per abilitare uno stato e una per disabilitarlo.

//Scripts/Characters/StateMachine.cs

using Godot;

using System;

public partial class StateMachine : Node

{

    [Export] private Node currentState;

    [Export] private Node[] states;

    public override void \_Ready()

    {

        currentState.Notification(5001);

    }

    public void SwitchState<T>()

    {

        Node newState = null;

        foreach(Node state in states)

        {

            if(state is T)

            {

                newState = state;

            }

        }

        if(newState == null){ return; }

        //invio il segnale che disabilita physics per lo stato corrente

        currentState.Notification(5002);

        currentState = newState;

        //invio il segnale che abilita physics lo stato corrente

        currentState.Notification(5001);

    }

}

//Scripts/Characters/Player/PlayerIdleState.cs

using Godot;

using System;

public partial class PlayerIdleState : Node

{

   private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        SetPhysicsProcess(false);

    }

    public override void \_PhysicsProcess(double delta)

    {

        //GD.Print("Idle state physics is active");

        if (characterNode.direction != Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerMoveState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

            SetPhysicsProcess(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

        }

    }

}

//Scripts/Characters/Player/PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : Node

{

    private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

SetPhysicsProcess(false);

    }

    public override void \_PhysicsProcess(double delta)

    {

        //GD.Print("Move State physics is active");

        if(characterNode.direction == Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

            SetPhysicsProcess(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

        }

    }

}

### Introduzione del Dash state

Aggiungiamo l’animazione per l’attacco (Dash state). Selezioniamo AnimationPlayer e aggiungiamo l’animazione Dash. Prendiamo le immagini dell’animazione dalla cartella:

Assets/Sprites/Characters/Player/Sliding/

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Aggiungiamo un nouvo Node al Player e chiamiamolo DashState. Associamo a questo Node lo script:

Scripts/Characters/Player/PlayerDashState.cs

using Godot;

using System;

public partial class PlayerDashState : Node

{

    private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if(what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_DASH);

        }

    }

}

Gestiamo la gerarchia dei nodi come indicato in figura. Si noti che Godot esegue gli script associati ai nodi nell’ordine in cui sono inseriti nella gerarchia dall’alto verso il basso. In questo caso per evitare che la StateMachine possa andare in errore mettiamo i nodi di stato come figli di StateMachine. In questo modo avremo la certezza che saranno prima creati i nodi figli e poi sarà eseguito il codice del nodo parent.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Aggiungiamo anche il nuovo stato all’array degli stati della StateMachine:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

### Transizione verso il Dash State

In Project>Settings>Input Map aggiungiamo un input per il Dash:

Digitiamo Dash e poi Add, quindi selezioniamo su “+” e scegliamo “Shift” come tasto di input.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Il Player può avere una transizione verso lo stato Dash sia che si trovi nello stato Idle che nello stato Move. Per rendere possibile questa transizione possiamo fare l’override del metodo \_Input nei due stati e intercettare la pressione del tasto Shift.

Scripts/Characters/Player/PlayerIdleState.cs

using Godot;

using System;

public partial class PlayerIdleState : Node

{

   private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        SetPhysicsProcess(false);

        SetProcessInput(false);

    }

    public override void \_PhysicsProcess(double delta)

    {

        if (characterNode.direction != Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerMoveState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

            SetPhysicsProcess(true);

            SetProcessInput(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

            SetProcessInput(false);

        }

    }

    public override void \_Input(InputEvent @event)

    {

        if(Input.IsActionJustPressed(GameConstants.ANIM\_DASH))

        {

            characterNode.stateMachineNode.SwitchState<PlayerDashState>();

        }

    }

}

Scripts/Characters/Player/PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : Node

{

    private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        SetPhysicsProcess(false);

        SetProcessInput(false);

    }

    public override void \_PhysicsProcess(double delta)

    {

        if(characterNode.direction == Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

            SetPhysicsProcess(true);

            SetProcessInput(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

            SetProcessInput(false);

        }

    }

    public override void \_Input(InputEvent @event)

    {

        if(Input.IsActionJustPressed(GameConstants.ANIM\_DASH))

        {

            characterNode.stateMachineNode.SwitchState<PlayerDashState>();

        }

    }

}

Si noti che è stato utilizzato anche il metodo SetProcessInput per abilitare o disabilitare l’input di uno stato, dal momento che entrambi gli stati (Idle e Move) processano l’input per verificare se effettuare la transizione verso il Dash state.

Arrivati a questo punto il Player può andare nello stato Dash sia a partire dallo stato Idle che a partire dallo stato Move. Tuttavia, una volta che il Player è passato nello stato Dash non torna più nello stato precedente.

### Aggiunta di un timer per lo stato Dash

L’idea che si vuole implementare è che, una volta che il Player è entrato nello stato Dash, vi rimane per un tempo determinato da un timer e poi automaticamente ritorna nello stato Idle.

La classe Timer è descritta nella documentazione di Godot:

<https://docs.godotengine.org/en/stable/classes/class_timer.html>

Il timer dovrebbe essere visibile solo allo stato DashState.

Un timer ha un metodo Start che lo fa partire e poi è possibile richiamare un evento che viene attivato alla scadenza del timer. In Godot gli eventi prendono il nome di Signal:

<https://docs.godotengine.org/en/stable/classes/class_signal.html>

Vediamo il codice di PlayerDashState con l’introduzione del timer:

using Godot;

using System;

public partial class PlayerDashState : Node

{

    private Player characterNode;

    [Export] private Timer dashTimerNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        dashTimerNode.Timeout += HandleDashTimeout;

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if(what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_DASH);

            dashTimerNode.Start();

        }

    }

    private void HandleDashTimeout()

    {

        characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

    }

}

Il timer deve essere associato al campo di DashState dalla Gui di Godot, quindi, dopo aver compilato il progetto:

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

Con la soluzione proposta, si ha tuttavia il problema che il Player può spostarsi anche quando è nello stato Dash. Per fare in modo che il Player possa muoversi solo quando è nello stato Move occorre fare qualche modifica anche al codice di Player.cs, spostando il codice che fa muove il Player dallo script di Player a quello di PlayerMoveState:

Player.cs

using Godot;

using System;

public partial class Player : CharacterBody3D

{

    [ExportGroup("Required Nodes")]

    [Export] public AnimationPlayer animPlayerNode;

    [Export] public Sprite3D spriteNode;

    [Export] public StateMachine stateMachineNode;

    public Vector2 direction = new();

    public override void \_Input(InputEvent @event)

    {

        direction = Input.GetVector(

            GameConstants.INPUT\_MOVE\_LEFT, GameConstants.INPUT\_MOVE\_RIGHT,

            GameConstants.INPUT\_MOVE\_FORWARD, GameConstants.INPUT\_MOVE\_BACKWARD

        );

    }

    public void Flip()

    {

        bool isNotMovingHorizontally = Velocity.X == 0;

        if (isNotMovingHorizontally) { return; }

        bool isMovingLeft = Velocity.X < 0;

        spriteNode.FlipH = isMovingLeft;

    }

}

PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : Node

{

    private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        SetPhysicsProcess(false);

        SetProcessInput(false);

    }

    public override void \_PhysicsProcess(double delta)

    {

        if(characterNode.direction == Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

            return;

        }

        characterNode.Velocity = new(characterNode.direction.X, 0, characterNode.direction.Y);

        characterNode.Velocity \*= 5;

        characterNode.MoveAndSlide();

        characterNode.Flip();

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

            SetPhysicsProcess(true);

            SetProcessInput(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

            SetProcessInput(false);

        }

    }

    public override void \_Input(InputEvent @event)

    {

        if(Input.IsActionJustPressed(GameConstants.ANIM\_DASH))

        {

            characterNode.stateMachineNode.SwitchState<PlayerDashState>();

        }

    }

}

### Miglioramento dello stato Dash

Quando si entra nello stato Dash il Player non si muove, applica solo l’animazione corrispondente al Dash. Per fare in modo che il Player si possa spostare mentre è nello stato Dash, modifichiamo il codice come segue:

using Godot;

using System;

public partial class PlayerDashState : Node

{

    private Player characterNode;

    [Export] private Timer dashTimerNode;

    [Export] private float speed = 10;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        dashTimerNode.Timeout += HandleDashTimeout;

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_DASH);

            characterNode.Velocity = new(

                characterNode.direction.X, 0, characterNode.direction.Y

            );

            if (characterNode.Velocity == Vector3.Zero)

            {

                characterNode.Velocity = characterNode.spriteNode.FlipH ?

                    Vector3.Left :

                    Vector3.Right;

            }

            characterNode.Velocity \*= speed;

            dashTimerNode.Start();

        }

    }

    public override void \_PhysicsProcess(double delta)

    {

        characterNode.MoveAndSlide();

        characterNode.Flip();

    }

    private void HandleDashTimeout()

    {

        characterNode.Velocity = Vector3.Zero;

        characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

    }

}

In questo caso si verifica un problema nello stato Idle: se si prova a mandare in esecuzione il gioco si noterà che dopo aver dato un input WASD la velocità del Player rimane costante anche se il Player va nello stato Idle. Per evitare questo problema si può modificare lo script PlayerIdleState in modo che quando entra nello stato Idle imposta la velocità a zero.

using Godot;

using System;

public partial class PlayerIdleState : Node

{

   private Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        SetPhysicsProcess(false);

        SetProcessInput(false);

    }

    public override void \_PhysicsProcess(double delta)

    {

        if (characterNode.direction != Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerMoveState>();

        }

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            characterNode.Velocity = Vector3.Zero;

            characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

            SetPhysicsProcess(true);

            SetProcessInput(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

            SetProcessInput(false);

        }

    }

    public override void \_Input(InputEvent @event)

    {

        if(Input.IsActionJustPressed(GameConstants.ANIM\_DASH))

        {

            characterNode.stateMachineNode.SwitchState<PlayerDashState>();

        }

    }

}

Con questa modifica si ottiene il comportamento atteso.

### Riscrittura delle classi con l’uso dell’ereditarietà

Alcune parti del codice presenti in PlayerIdleState, PlayerMoveState e PlayerDashState possono essere messe a fattor comune in una classe PlayerState da cui far discendere le classi suddette.

PlayerState.cs

using Godot;

public abstract partial class PlayerState: Node

{

    protected Player characterNode;

    public override void \_Ready()

    {

        characterNode = GetOwner<Player>();

        SetPhysicsProcess(false);

        SetProcessInput(false);

    }

    public override void \_Notification(int what)

    {

        base.\_Notification(what);

        if (what == 5001)

        {

            EnterState();

            SetPhysicsProcess(true);

            SetProcessInput(true);

        }

        else if (what == 5002)

        {

            SetPhysicsProcess(false);

            SetProcessInput(false);

        }

    }

    protected virtual void EnterState()

    {

    }

}

Si noti che la classe PlayerState è stata definita come abstract e pertanto non può essere istanziata direttamenete.

PlayerIdleState.cs

using Godot;

using System;

public partial class PlayerIdleState : PlayerState

{

    public override void \_PhysicsProcess(double delta)

    {

        if (characterNode.direction != Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerMoveState>();

        }

    }

    public override void \_Input(InputEvent @event)

    {

        if(Input.IsActionJustPressed(GameConstants.ANIM\_DASH))

        {

            characterNode.stateMachineNode.SwitchState<PlayerDashState>();

        }

    }

    protected override void EnterState()

    {

        characterNode.Velocity = Vector3.Zero;

        characterNode.animPlayerNode.Play(GameConstants.ANIM\_IDLE);

    }

}

PlayerMoveState.cs

using Godot;

using System;

public partial class PlayerMoveState : PlayerState

{

    public override void \_PhysicsProcess(double delta)

    {

        if(characterNode.direction == Vector2.Zero)

        {

            characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

            return;

        }

        characterNode.Velocity = new(characterNode.direction.X, 0, characterNode.direction.Y);

        characterNode.Velocity \*= 5;

        characterNode.MoveAndSlide();

        characterNode.Flip();

    }

    protected override void EnterState()

    {

        characterNode.animPlayerNode.Play(GameConstants.ANIM\_MOVE);

    }

    public override void \_Input(InputEvent @event)

    {

        if(Input.IsActionJustPressed(GameConstants.ANIM\_DASH))

        {

            characterNode.stateMachineNode.SwitchState<PlayerDashState>();

        }

    }

}

PlayerDashState.cs

using Godot;

using System;

public partial class PlayerDashState : PlayerState

{

    [Export] private Timer dashTimerNode;

    [Export] private float speed = 10;

    public override void \_Ready()

    {

        base.\_Ready();

        dashTimerNode.Timeout += HandleDashTimeout;

    }

    protected override void EnterState()

    {

        characterNode.animPlayerNode.Play(GameConstants.ANIM\_DASH);

        characterNode.Velocity = new(

            characterNode.direction.X, 0, characterNode.direction.Y

        );

        if (characterNode.Velocity == Vector3.Zero)

        {

            characterNode.Velocity = characterNode.spriteNode.FlipH ?

                Vector3.Left :

                Vector3.Right;

        }

        characterNode.Velocity \*= speed;

        dashTimerNode.Start();

    }

    public override void \_PhysicsProcess(double delta)

    {

        characterNode.MoveAndSlide();

        characterNode.Flip();

    }

    private void HandleDashTimeout()

    {

        characterNode.Velocity = Vector3.Zero;

        characterNode.stateMachineNode.SwitchState<PlayerIdleState>();

    }

}

### Exported properties

<https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_exports.html>

## Progetto di un livello

### Preparazione del livello

Il pacchetto di 3D assets utilizzato nel progetto è scaricabile dal link:

<https://kaylousberg.itch.io/kaykit-dungeon-remastered>

Se si scarica direttamente il pacchetto degli assets dal sito dell’autore si avranno gli assets in diversi formati supportati da Godot.

I formati 3D supportati da Godot sono descritti nella documentazione ufficiale di Godot:

<https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html>

In particolare, il formato raccomandato per Godot è glTF 2.0, anche se il Game Engine ne supporta molti altri.

### Creazione di una Mesh Library

Da Godot creiamo una nuova scena con root node 3D:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Rinominiamo il nodo in Tiles e salviamolo in Scenes/Levels. Digitiamo ctrl+s per salvare la scena come mostrato nella figura seguente:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Aggiungiamo un modello alla scena. Dal file system di Godot cerchiamo floor\_tile\_small e trasciniamolo nella gerarchia degli oggetti della scena:

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

Allo stesso modo aggiungiamo anche i seguenti assets:

wall.gltf.glb

stairs\_wood\_decorated.gltf.glb

wall\_corner.gltf.glb

wall\_Tsplit.gltf.glb

wall\_open\_scaffold.gltf.glb

wall\_doorway\_scaffold.gltf.glb

Dopo aver inserito gli elementi indicati otteniamo una scena come quella riportata di seguito:

![A screenshot of a video game  Description automatically generated](data:image/png;base64...)

### Uso di una Grid Map

Esportiamo la scena con gli assets come Mesh Library:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Creiamo una cartella Resources e salviamo al suo interno il file contenente la MeshLibrary con il nome tiles, come mostrato di seguito:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

La MeshLibrary è ora nelle risorse:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Ora bisogna importare la MeshLibrary nella Main Scene. Selezioniamo la main scene e, dopo aver selezionato il nodo Main, aggiungiamo un oggetto di tipo Node3D che chiamiamo Environment. Dopo aver selezionato il nodo Environment, aggiungiamo un nodo figlio di tipo GridMap, che chiameremo FloorGridMap. Il nodo FloorGridMap servirà per stendere le mattonelle del pavimento.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Dalle proprietà dell’oggetto FloorGridMap, selezioniamo la Mesh Library tiles.tres creata in precedenza. Per selezionare una Mesh Library basta utilizzare il comando Quick Load, come descritto nell’immagine sottostante.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Una volta caricata la risorsa tiles avremo la possibilità di importare i componenti che abbiamo caricato nella Mesh Library.

Quando carichiamo gli asset nella Grid Map possiamo definire anche la dimensione di ogni singola cella della mappa. In questo caso possiamo lasciare le impostazioni di default e avere celle 2m x 2m x 2m:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

A partire dal centro del mondo (il punto di intersezione degli assi) cominciamo a posizionare gli assets, a partire dagli oggetti di tipo floor\_tile\_small. Nel caso in cui l’orientazione dell’asset non fosse corretta, potremo usare i tasti WASD per ruotare gli asset selezionati.

Una Grid Map ha anche un campo Floor che rappresenta il piano su cui di lavoro. Nel caso delle mattonelle occorre utilizzare il floor 0.

Disegniamo un pavimento 6 x 32.

Se ora provassimo ad aggiungere i muri direttamente sul pavimento avremmo un problema: sotto ai muri scomparirebbero le mattonele. Questo è dovuto al fatto che su un floor della Grid Map può essere messo un solo oggetto alla volta.

Per posizionare correttamente i muri sopra le mattonelle conviene creare un nuovo strato di tipo GridMap all’interno dell’oggetto Environment. Chiamiamo questo oggetto WallGridMap:

![A screenshot of a computer menu  Description automatically generated](data:image/png;base64...)

Anche per l’oggetto WallGridMap dovremo caricare con il Quick Load la Mesh Library tiles. Nel caso della Grid Map WallGridMap occorrerà definire una cell size di 4 m x 2 m x 1 m per avere un allineamento perfetto con le dimensioni degli asset relativi ai muri.

Per creare un muro più alto di quello fornito negli assets della Mesh Library basta mettere due muri uno sopra l’altro. Questo può essere ottenuto agendo sul parametro Flor e utilizzando un valore di 2 per il secondo livello di mura.

Disegniamo un livello come ci piacerebbe, con spazi chiusi e spazi aperti.

Il risultato potrebbe essere qualcosa di simile al seguente ambiente:

![A video game with a square building  Description automatically generated](data:image/png;base64...)

### Collegamento di una Camera al Player

Con le impostazioni precedenti l’oggetto Camera3D ha un riferimento che collegato al Main: il posizionamento della camera è relativo all’ambiente Main. Se volessimo fare in modo che la camera seguisse il Player dovremmo semplicemente fare in modo che l’oggetto Camera3D sia collegato direttamente al Player. In altri termini l’oggetto Camera3D deve essere figlio di Player e non di Main. Per ottenere questo risultato basterà trascinare l’oggetto Camera3D sull’oggetto Player:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Per avere una visione ottimale occorre modificare i parametri di Trasform dell’oggetto Camera3D e ridimensionare il Player. Con le impostazioni attuali il Player è troppo grande; per poter cambiare le sue dimensioni basta andare sulla scena player e selezionare Sprite3D:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Dalle proprietà dello Sprite3D, modificare il campo Pixel Size e portarlo a 0.0025m.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Tornare sulla Main scene e modificare le impostazioni della Camera3D (che ora dovrebbe essere collegata al Player e non al Main) come indicato in figura:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

La visuale dovrebbe essere simile alla seguente:

![A video game with a cartoon character  Description automatically generated](data:image/png;base64...)

### Aggiungere le collisioni

In Godot è possibile far interagire oggetti che sono nella stessa dimensione se questi sono nello stesso Layer. In Godot sono presenti fino a 32 Layer. È anche possibile fare in modo che oggetti di Layer differenti possano interagire tra di loro, oppure che si ignorino a vicenda.

Per prima cosa assegniamo i nomi ai livelli del nostro gioco.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Selezioniamo la scena Player e, dopo aver selezionato l’oggetto Player, dalla finestra delle proprietà, configuriamo la sezione CollisionObject3D, come indicato nella figura:

![A screenshot of a computer program  Description automatically generated](data:image/png;base64...)

La configurazione mostra che l’oggetto Player è all’interno del Layer 1 (Player) e può intercettare gli oggetti che si trovano nel Layer 1 (Environment). Se avessimo un gioco multiplayer potremmo selezionare nella Sezione Collision Mask anche il Layer 2 per intercettare anche le collisioni con altri players.

Dopo la definizione dei livelli per il Player dobbiamo anche dare una Shape al Player. Selezioniamo il Player della scena player e aggiungiamo un oggetto di tipo CollisionShape3D:

![A screenshot of a video game  Description automatically generated](data:image/png;base64...)

La Shape di tipo CapsuleShape3D deve essere posizionata in modo che i piedi del nostro Sprite siano sul bordo inferiore della capsula, altrimenti il personaggio apparirebbe fluttuante sopra il pavimento. Salviamo la scena e effettuiamo una modifica anche agli assets della scena tiles.

Per dare una Shape anche agli assets che abbiamo inserito nella scena tiles dobbiamo reimportare gli oggetti, dando diverse opzioni di import agli assets:

Dal file system degli assets ricerchiamo l’oggetto floor\_tile\_small e facendo doppio click sull’oggetto apriamo la finestra delle opzioni dell’oggetto. Selezioniamo floor\_tile\_small nella scena e abilitiamo la Porperty Physics; inoltre definiamo il Layer 1 come layer di appartenenza della mattonella e deselezioniamo la Mask, perché sarà il Player ad intercettare il pavimento e non il viceversa. Selezioniamo la Shape Type per definire come fisicamente viene definito l’oggetto. Possiamo utilizzare una Simple Convex, oppure una Trimesh. Nel caso del pavimento va bene anche una Simple Convex Shape perché non c’è bisogno di grande accuratezza. Una shape di tipo Trimesh è più accurata, ma richiede maggiore calcolo computazionale dal game engine.

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Come fatto per la tile, occorre reimportare anche tutti gli altri assets e fare in modo che appartengano al Layer 1. Pe la scelta del tipo di shape type si può utilizzare il seguente schema:

![A screen shot of a computer  Description automatically generated](data:image/png;base64...)

Dopo aver fatto il reimport di tutti gli asset, salvare la scena tiles e poi dal menu Scene > Export As> MeshLibrary e poi selezionare lo stesso file utilizzato precedentemente per definire la Mesh Library. Quando andremo a salvare dovremo assicurarci che sia selezionata l’opzione “Merge with existing”

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Al salvataggio potrebbero essere mostrati degli errori, ma questo non è un problema, è un piccolo bug di Godot che però non ha implicazioni. Se ora si prova a far ripartire il gioco, si vedrà che il Player non può più passare attraverso i muri.

### Aggiunta di un angolo di inclinazione (per le scale)

Se si prova a giocare con il Player si vedrà che, quando si arriva alle scale, il Player non è in grado di salire. Il motivo di ciò è lo Shape Type utilizzato per dare una forma fisica alla scala ha un gradino iniziale verticale.

![A drawing of a staircase  Description automatically generated](data:image/png;base64...)

Una soluzione potrebbe essere quella di ridisegnare la scala, ma porterebbe via tempo; un’altra soluzione è quella di modificare il modo in cui il Player percepisce lo spazio attorno. In particolare c’è una proprietà del Player che si chiama Floor e che indica il massimo angolo oltre il quale un una pendenza è ancora considerata una parte del pavimento:

![A screenshot of a computer  Description automatically generated](data:image/png;base64...)

Modificando questo angolo, ad esempio a 89° si ottiene il risultato atteso. C’è tuttavia ancora qualche problema: se si prova ad attivare il dash state sulla scala si vedrà che il Player può fluttuare nell’aria. Per ovviare a questo problema si può agire sul parametro Snap Length del Player, impostando un valore più alto del default, ad esempio, 0.2 m. Tuttavia, se si prova ad andare a destra e sinistra sulla scala si vedrà che comunque il Player sta in aria. Per risolvere anche questo problema dovremo aggiungere delle pareti invisibili ai lati delle scale.